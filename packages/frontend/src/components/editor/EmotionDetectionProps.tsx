/**
 * Settings of the Emotion Detection behavior: which calibration profile it
 * uses, the emotions and the avatar expressions they drive, the calibration
 * captures (a record button per state), and how the output is held.
 *
 * Writes `config.{profileId, emotions, hold}`; a capture is asked for through
 * `config.captureRequest` (off the undo stack: it is a command, not an edit)
 * and carried out by the behavior's graph on the server, which records the
 * tracker's raw ARKit frames into the profile (an `emotion_profile` document of
 * the project). What the server is doing comes back as its `emotion` status.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMeshAll, useMeshField } from '@fennsorenn/mesh-react';
import { useCollection } from '../../mesh/useCollection';
import {
  defaultEmotions,
  normalizeEmotions,
  type EmotionDef,
  type EmotionFitReport,
  type EmotionHoldOptions,
  type EmotionProfileDoc,
} from '@vspark/shared/emotionDetection';
import { randomUUID } from '@fennsorenn/mesh';
import { HelpButton } from '../../help/HelpButton';
import { useConfirm } from '../DialogProvider';
import { commitBehaviorPatch } from '../../mesh/behaviorWrites';
import { collectionOf, createDoc, removeDoc } from '../../mesh/docs';
import { useAllBehaviors } from '../../mesh/behaviorReads';
import { useServerStatus } from '../../mesh/runtime';
import { useProjectStore } from '../../store/projectStore';
import { type Behavior } from '../../store/editorTypes';
import { NumInput } from './numericInputs';
import { parentIdOf } from '../../mesh/tree';

/** Seconds a capture records, and the countdown before it starts. */
const CAPTURE_SECONDS = 3;
const GET_READY_SECONDS = 2;
/** Margin below which an emotion is too close to neutral to trust. */
const WEAK_MARGIN = 0.12;
/** Strength an emotion may read on another state before it is flagged. */
const HIGH_CROSSTALK = 0.3;

interface CaptureStatus {
  handled: string | null;
  recording: { id: string; endsAt: number } | null;
  last: { id: string; ok: boolean; frames: number; error?: string } | null;
}

interface EmotionStatusDoc {
  capture?: CaptureStatus;
  report?: EmotionFitReport[];
  emotions?: string[];
  strengths?: number[];
  holding?: boolean;
}

const row: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};
const hint: React.CSSProperties = {
  fontSize: 10,
  color: '#555',
  lineHeight: 1.4,
};
const btn: React.CSSProperties = {
  fontSize: 11,
  padding: '2px 8px',
  background: '#2a2a2a',
  border: '1px solid #3a3a3a',
  borderRadius: 3,
  color: '#bbb',
  cursor: 'pointer',
};
const input: React.CSSProperties = {
  fontSize: 12,
  padding: '2px 6px',
  background: '#1c1c1c',
  border: '1px solid #333',
  borderRadius: 3,
  color: '#ccc',
  minWidth: 0,
};
const card: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  padding: 6,
  border: '1px solid #2c2c2c',
  borderRadius: 4,
};

/**
 * Shown above a tracker's face mappers: which expressions an Emotion Detection
 * behavior on the same avatar takes over while it is on. The mapper's own rows
 * for them stay as they are and apply again when it is off.
 */
export function EmotionOverrideNote({ nodeId }: { nodeId: string }) {
  const { t } = useTranslation('properties');
  const keys = new Set<string>();
  let active = false;
  for (const b of useAllBehaviors()) {
    if (
      parentIdOf(b) !== nodeId ||
      b.kind !== 'emotion_detection' ||
      !b.enabled
    )
      continue;
    active = true;
    const stored = (b.config as { emotions?: unknown } | undefined)?.emotions;
    const emotions =
      stored === undefined ? defaultEmotions() : normalizeEmotions(stored);
    for (const e of emotions)
      if (e.enabled !== false) for (const tg of e.targets) keys.add(tg.key);
  }
  if (!active) return null;
  return (
    <div
      className="vs-emotion-override-note"
      style={{ fontSize: 10, color: '#c0a050', lineHeight: 1.4 }}
    >
      {t('emotionDetection.overrideNote', { keys: [...keys].join(', ') })}
    </div>
  );
}

/** A capture slot: neutral or an emotion, still or talking. */
interface Slot {
  emotion: string | null;
  talking: boolean;
}
const slotKey = (s: Slot) => `${s.emotion ?? ''}\u0000${s.talking}`;

export function EmotionDetectionProps({
  comp,
  nameOptions,
}: {
  comp: Behavior;
  /** Expression and morph target names of the avatar, as suggestions. */
  nameOptions: string[];
}) {
  const { t } = useTranslation('properties');
  const confirm = useConfirm();
  const projectId = useProjectStore((s) => s.projectId) ?? '';
  const config = (comp.config ?? {}) as {
    profileId?: string;
    emotions?: unknown;
    hold?: EmotionHoldOptions;
  };
  const emotions =
    config.emotions === undefined
      ? defaultEmotions()
      : normalizeEmotions(config.emotions);
  const hold = config.hold ?? {};

  const profiles = useMeshAll(
    useCollection<EmotionProfileDoc>('emotion_profile')
  ).filter((p) => parentIdOf(p) === projectId);
  const profile = profiles.find((p) => p.id === config.profileId);
  const status = useServerStatus('emotion', comp.id) as
    | EmotionStatusDoc
    | undefined;
  const capture = status?.capture;
  const listId = `vs-emotion-names-${comp.id}`;

  const save = (p: Record<string, unknown>) =>
    commitBehaviorPatch(comp.id, { config: p });
  const saveEmotions = (next: EmotionDef[]) => save({ emotions: next });
  const patchEmotion = (idx: number, p: Partial<EmotionDef>) =>
    saveEmotions(emotions.map((e, i) => (i === idx ? { ...e, ...p } : e)));

  // ── Profile ───────────────────────────────────────────────────────────────
  const newProfile = async () => {
    if (!projectId) return;
    const id = randomUUID();
    await createDoc<EmotionProfileDoc>(
      'emotion_profile',
      {
        id,
        name: t('emotionDetection.profileDefaultName', {
          n: profiles.length + 1,
        }),
        source: '',
        captures: [],
      },
      { rtype: 'project', id: projectId }
    );
    save({ profileId: id });
  };
  const deleteProfile = async () => {
    if (!profile) return;
    const ok = await confirm({
      message: t('emotionDetection.profileDeleteConfirm'),
      danger: true,
    });
    if (!ok) return;
    await removeDoc('emotion_profile', profile.id);
    save({ profileId: '' });
  };
  const clearCapture = (slot: Slot) => {
    if (!profile) return;
    collectionOf<EmotionProfileDoc>('emotion_profile').set(
      profile.id,
      'captures',
      profile.captures.filter((c) => slotKey(c) !== slotKey(slot))
    );
  };

  // ── Capture ───────────────────────────────────────────────────────────────
  // Get ready (client side) → asked (waiting for the server to take it up) →
  // recording (server) → done / failed (server's `last`).
  const [pending, setPending] = useState<{
    slot: Slot;
    id: string;
    startsAt: number;
  } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const asked = useRef<string | null>(null);
  const recording = capture?.recording ?? null;
  const busy = pending !== null || recording !== null;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [busy]);
  useEffect(() => {
    if (!pending || now < pending.startsAt || asked.current === pending.id)
      return;
    asked.current = pending.id;
    // A command, not an edit: off the undo stack.
    collectionOf('behavior').set(
      comp.id,
      'config.captureRequest',
      {
        id: pending.id,
        at: Date.now(),
        emotion: pending.slot.emotion,
        talking: pending.slot.talking,
        seconds: CAPTURE_SECONDS,
      },
      { undo: false }
    );
  }, [pending, now, comp.id]);
  useEffect(() => {
    // The server finished (or refused) what we asked for.
    if (pending && capture?.last?.id === pending.id && !recording)
      setPending(null);
  }, [pending, capture?.last?.id, recording]);
  // Asked, but the server has not taken it up: no face frames are arriving.
  const waiting =
    pending !== null &&
    asked.current === pending.id &&
    capture?.handled !== pending.id &&
    now - pending.startsAt > 1500;

  const record = (slot: Slot) =>
    setPending({
      slot,
      id: randomUUID(),
      startsAt: Date.now() + GET_READY_SECONDS * 1000,
    });
  const cancel = () => setPending(null);

  const captured = (slot: Slot) =>
    profile?.captures.find((c) => slotKey(c) === slotKey(slot));
  const reportOf = (id: string) =>
    status?.report?.find((r) => r.emotion === id);
  const strengthOf = (id: string) => {
    const i = status?.emotions?.indexOf(id) ?? -1;
    return i >= 0 ? (status?.strengths?.[i] ?? 0) : null;
  };

  const slotButton = (slot: Slot, cls: string) => {
    const mine = pending !== null && slotKey(pending.slot) === slotKey(slot);
    const have = captured(slot);
    let label = slot.talking
      ? t('emotionDetection.recordTalking')
      : t('emotionDetection.record');
    if (mine && recording)
      label = t('emotionDetection.recording', {
        s: Math.max(0, Math.ceil((recording.endsAt - now) / 1000)),
      });
    else if (mine && now < pending.startsAt)
      label = t('emotionDetection.getReady', {
        s: Math.ceil((pending.startsAt - now) / 1000),
      });
    else if (mine) label = t('emotionDetection.starting');
    return (
      <span style={row}>
        <button
          className={cls}
          style={{
            ...btn,
            ...(mine && { borderColor: '#b5533c', color: '#e8a090' }),
          }}
          disabled={!profile || (busy && !mine)}
          onClick={() => (mine ? cancel() : record(slot))}
          title={
            slot.talking
              ? t('emotionDetection.recordTalkingTip')
              : t('emotionDetection.recordTip')
          }
        >
          {label}
        </button>
        {have && !mine && (
          <button
            className={`${cls}-clear`}
            style={{ ...btn, padding: '2px 5px', color: '#7a9' }}
            onClick={() => clearCapture(slot)}
            title={t('emotionDetection.clearCaptureTip')}
          >
            ✓
          </button>
        )}
      </span>
    );
  };

  const lastError =
    capture?.last && !capture.last.ok ? capture.last.error : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <datalist id={listId}>
        {nameOptions.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      <div style={{ ...row, justifyContent: 'space-between' }}>
        <span style={hint}>{t('emotionDetection.hint')}</span>
        <HelpButton
          topic="behaviors"
          anchor="emotion-detection"
          tip={t('help.emotionDetection')}
        />
      </div>

      {/* ── Calibration profile ─────────────────────────────────────────── */}
      <div style={card}>
        <div style={row}>
          <span style={{ fontSize: 12, color: '#aaa', flex: 'none' }}>
            {t('emotionDetection.profile')}
          </span>
          <select
            className="vs-emotion-profile"
            style={{ ...input, flex: 1 }}
            value={profile?.id ?? ''}
            onChange={(e) => save({ profileId: e.target.value })}
          >
            <option value="">{t('emotionDetection.profileNone')}</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name || p.id.slice(0, 8)}
              </option>
            ))}
          </select>
          <button
            className="vs-emotion-profile-new"
            style={btn}
            onClick={() => void newProfile()}
          >
            {t('emotionDetection.profileNew')}
          </button>
        </div>
        {profile ? (
          <div style={row}>
            <ProfileNameField
              profileId={profile.id}
              style={{ ...input, flex: 1 }}
            />
            <span style={hint}>
              {profile.source
                ? t('emotionDetection.profileSource', {
                    source: profile.source,
                  })
                : t('emotionDetection.profileEmpty')}
            </span>
            <button
              className="vs-emotion-profile-delete"
              style={btn}
              onClick={() => void deleteProfile()}
            >
              {t('emotionDetection.profileDelete')}
            </button>
          </div>
        ) : (
          <div style={hint}>{t('emotionDetection.profileNoneHint')}</div>
        )}
      </div>

      {(waiting || lastError) && (
        <div style={{ fontSize: 11, color: '#d09060', lineHeight: 1.4 }}>
          {waiting
            ? t('emotionDetection.errorWaiting')
            : t(`emotionDetection.error.${lastError}`, {
                defaultValue: t('emotionDetection.error.unknown'),
              })}
        </div>
      )}

      {/* ── Neutral ─────────────────────────────────────────────────────── */}
      <div style={card}>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <span style={{ fontSize: 12, color: '#ccc' }}>
            {t('emotionDetection.neutral')}
          </span>
          <span style={row}>
            {slotButton(
              { emotion: null, talking: false },
              'vs-emotion-rec-neutral'
            )}
            {slotButton(
              { emotion: null, talking: true },
              'vs-emotion-rec-neutral-talking'
            )}
          </span>
        </div>
        <div style={hint}>{t('emotionDetection.neutralHint')}</div>
      </div>

      {/* ── Emotions ────────────────────────────────────────────────────── */}
      {emotions.map((e, idx) => {
        const report = reportOf(e.id);
        const strength = strengthOf(e.id);
        const weak = report !== undefined && report.margin < WEAK_MARGIN;
        const leaks = report !== undefined && report.crosstalk > HIGH_CROSSTALK;
        return (
          <div
            key={e.id}
            style={{ ...card, opacity: e.enabled === false ? 0.6 : 1 }}
          >
            <div style={row}>
              <input
                type="checkbox"
                className="vs-emotion-enabled"
                checked={e.enabled !== false}
                onChange={(ev) =>
                  patchEmotion(idx, { enabled: ev.target.checked })
                }
              />
              <input
                className="vs-emotion-label"
                style={{ ...input, flex: 1 }}
                defaultValue={e.label ?? e.id}
                key={`${e.id}:${e.label ?? ''}`}
                onBlur={(ev) =>
                  ev.target.value !== (e.label ?? e.id) &&
                  patchEmotion(idx, { label: ev.target.value })
                }
              />
              <button
                className="vs-emotion-remove"
                style={btn}
                onClick={() =>
                  saveEmotions(emotions.filter((_, i) => i !== idx))
                }
                title={t('emotionDetection.removeEmotion')}
              >
                ✕
              </button>
            </div>

            {/* live strength */}
            <div
              style={{
                height: 4,
                background: '#222',
                borderRadius: 2,
                overflow: 'hidden',
              }}
              title={
                strength === null
                  ? t('emotionDetection.notCalibrated')
                  : `${Math.round(strength * 100)}%`
              }
            >
              <div
                style={{
                  width: `${Math.round((strength ?? 0) * 100)}%`,
                  height: '100%',
                  background: status?.holding ? '#806a30' : '#5a9a6a',
                }}
              />
            </div>

            {/* targets */}
            {e.targets.map((target, ti) => (
              <div key={ti} style={row}>
                <input
                  className="vs-emotion-target-key"
                  style={{ ...input, flex: 1 }}
                  list={listId}
                  defaultValue={target.key}
                  key={`${ti}:${target.key}`}
                  placeholder={t('emotionDetection.targetPlaceholder')}
                  onBlur={(ev) =>
                    ev.target.value !== target.key &&
                    patchEmotion(idx, {
                      targets: e.targets.map((x, i) =>
                        i === ti ? { ...x, key: ev.target.value } : x
                      ),
                    })
                  }
                />
                <NumInput
                  className="vs-emotion-target-weight"
                  value={target.weight ?? 1}
                  min={0}
                  max={1}
                  step={0.05}
                  precision={2}
                  style={{ width: 64 }}
                  title={t('emotionDetection.targetWeightTip')}
                  onCommit={(v) =>
                    patchEmotion(idx, {
                      targets: e.targets.map((x, i) =>
                        i === ti ? { ...x, weight: v } : x
                      ),
                    })
                  }
                />
                <button
                  aria-label={t('common:actions.remove')}
                  title={t('common:actions.remove')}
                  className="vs-emotion-target-remove"
                  style={btn}
                  onClick={() =>
                    patchEmotion(idx, {
                      targets: e.targets.filter((_, i) => i !== ti),
                    })
                  }
                >
                  ✕
                </button>
              </div>
            ))}
            <div style={{ ...row, justifyContent: 'space-between' }}>
              <button
                className="vs-emotion-target-add"
                style={btn}
                onClick={() =>
                  patchEmotion(idx, {
                    targets: [
                      ...e.targets,
                      { key: nameOptions[0] ?? e.id, weight: 1 },
                    ],
                  })
                }
              >
                {t('emotionDetection.addTarget')}
              </button>
              <span style={row}>
                {slotButton(
                  { emotion: e.id, talking: false },
                  'vs-emotion-rec'
                )}
                {slotButton(
                  { emotion: e.id, talking: true },
                  'vs-emotion-rec-talking'
                )}
              </span>
            </div>
            {(weak || leaks) && (
              <div style={{ fontSize: 10, color: '#d09060', lineHeight: 1.4 }}>
                {weak
                  ? t('emotionDetection.warnWeak')
                  : t('emotionDetection.warnCrosstalk')}
              </div>
            )}
          </div>
        );
      })}

      <div style={row}>
        <button
          className="vs-emotion-add"
          style={btn}
          onClick={() => {
            const id = randomUUID().slice(0, 8);
            saveEmotions([
              ...emotions,
              { id, label: t('emotionDetection.newEmotion'), targets: [] },
            ]);
          }}
        >
          {t('emotionDetection.addEmotion')}
        </button>
        <button
          className="vs-emotion-reset"
          style={btn}
          onClick={() => saveEmotions(defaultEmotions())}
        >
          {t('emotionDetection.resetEmotions')}
        </button>
      </div>

      {/* ── Hold ────────────────────────────────────────────────────────── */}
      <div style={card}>
        <div style={{ ...row, justifyContent: 'space-between' }}>
          <span style={{ fontSize: 12, color: '#aaa' }}>
            {t('emotionDetection.holdHeader')}
          </span>
          {status?.holding && (
            <span style={{ fontSize: 10, color: '#c0a050' }}>
              {t('emotionDetection.holding')}
            </span>
          )}
        </div>
        <div style={hint}>{t('emotionDetection.holdHint')}</div>
        <div style={row}>
          <NumInput
            className="vs-emotion-hold-enter"
            value={hold.enter ?? 3}
            min={1}
            max={20}
            step={0.5}
            precision={1}
            prefix={t('emotionDetection.holdEnter')}
            title={t('emotionDetection.holdEnterTip')}
            style={{ flex: 1 }}
            onCommit={(v) => save({ hold: { ...hold, enter: v } })}
          />
          <NumInput
            className="vs-emotion-hold-ms"
            value={(hold.holdMs ?? 1000) / 1000}
            min={0}
            max={10}
            step={0.1}
            precision={1}
            prefix={t('emotionDetection.holdTime')}
            suffix="s"
            title={t('emotionDetection.holdTimeTip')}
            style={{ flex: 1 }}
            onCommit={(v) => save({ hold: { ...hold, holdMs: v * 1000 } })}
          />
        </div>
      </div>
    </div>
  );
}

/** The profile's name, bound to its document: it follows a rename made
 *  elsewhere while it isn't being edited, and commits once on blur. */
function ProfileNameField({
  profileId,
  style,
}: {
  profileId: string;
  style: React.CSSProperties;
}) {
  const name = useMeshField(
    useCollection<EmotionProfileDoc>('emotion_profile'),
    profileId,
    'name',
    '',
    { livePreview: false }
  );
  return (
    <input className="vs-emotion-profile-name" style={style} {...name.bind()} />
  );
}
