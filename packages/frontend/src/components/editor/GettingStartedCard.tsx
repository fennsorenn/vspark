/**
 * The Getting started card over the 3D view of a new project (UX B22,
 * MAIN-15): four first steps, each ticked off from the project's mesh
 * documents as it is done, with a "Show me" that points at the control and
 * opens the help section for it.
 *
 * - Step states are derived live (no copies): an avatar node, an avatar with
 *   a model file, a tracking behavior on an avatar, a connected OBS
 *   connection.
 * - Only projects created since the card exists show it (plan D26: new
 *   projects only).
 * - "Hide", and finishing every step, are remembered per project in this
 *   browser (localStorage): the card does not come back once gone, even if a
 *   step later falls back (OBS closed).
 * - The card lets clicks through to the viewport and gizmos: only its
 *   buttons take the pointer.
 */
import { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSelectionStore } from '../../store/selectionStore';
import { useLayoutStore, type BottomDockTab } from '../../store/layoutStore';
import { useSceneNodes } from '../../mesh/nodes';
import { useAllBehaviors } from '../../mesh/behaviorReads';
import { useProjectDoc } from '../../mesh/projects';
import { useHelpStore } from '../../help/helpStore';
import { HelpButton } from '../../help/HelpButton';
import { highlightControl } from '../../lib/uiHighlight';
import { useObsLink } from './OutputPopover';
import { parentIdOf } from '../../mesh/tree';

/** Projects created on or after this day are "new" and show the card; older
 *  ones never do. The day the card shipped. */
export const GETTING_STARTED_SINCE = '2026-12-28';

/** Node kinds that are avatars. */
const AVATAR_KINDS = new Set(['avatar', 'live2d']);

/** Behavior kinds that bring live motion to an avatar. */
const TRACKING_KINDS = new Set([
  'vmc_receiver',
  'vmc_receiver_2d',
  'ifacialmocap_receiver',
  'mediapipe_tracker',
  'learned_tracker',
]);

export type GettingStartedStep = 'avatar' | 'model' | 'tracking' | 'obs';
export const GETTING_STARTED_STEPS: GettingStartedStep[] = [
  'avatar',
  'model',
  'tracking',
  'obs',
];

/** Which steps are done, from the project's nodes (own, not projected from a
 *  peer), the behaviors, and whether OBS is connected. */
export function gettingStartedDone(
  nodes: readonly {
    id: string;
    kind: string;
    filePath?: string | null;
    remote?: boolean;
  }[],
  behaviors: readonly { kind: string; enabled?: boolean }[],
  obsConnected: boolean
): Record<GettingStartedStep, boolean> {
  const avatars = nodes.filter((n) => !n.remote && AVATAR_KINDS.has(n.kind));
  const avatarIds = new Set(avatars.map((n) => n.id));
  return {
    avatar: avatars.length > 0,
    model: avatars.some((n) => !!n.filePath),
    tracking: behaviors.some(
      (b) =>
        avatarIds.has(parentIdOf(b)) &&
        TRACKING_KINDS.has(b.kind) &&
        b.enabled !== false
    ),
    obs: obsConnected,
  };
}

/** True for a project created on or after GETTING_STARTED_SINCE. The
 *  server's `created_at` is "YYYY-MM-DD HH:MM:SS" (or ISO); the day is
 *  enough. Unknown: not new. */
export function isNewProject(createdAt: string | undefined): boolean {
  if (!createdAt) return false;
  return createdAt.slice(0, 10) >= GETTING_STARTED_SINCE;
}

const LS_PREFIX = 'vspark.gettingStarted.';

/** 'hidden' (Hide) or 'done' (every step was done), or null. */
function readDismissed(projectId: string): string | null {
  try {
    return localStorage.getItem(LS_PREFIX + projectId);
  } catch {
    return null;
  }
}

function writeDismissed(projectId: string, value: 'hidden' | 'done'): void {
  try {
    localStorage.setItem(LS_PREFIX + projectId, value);
  } catch {
    /* storage unavailable: the card just comes back next time */
  }
}

/** What "Show me" does per step: the dock tab to open, the control to
 *  highlight, and the help section. */
const SHOW_ME: Record<
  GettingStartedStep,
  {
    tab?: BottomDockTab;
    handle: string;
    topic: string;
    anchor: string;
    selectAvatar?: boolean;
  }
> = {
  avatar: {
    tab: 'models',
    handle: 'vs-tab-models',
    topic: 'avatar',
    anchor: 'loading',
  },
  model: {
    tab: 'models',
    handle: 'vs-upload',
    topic: 'avatar',
    anchor: 'loading',
  },
  tracking: {
    tab: 'components',
    handle: 'vs-tab-components',
    topic: 'behaviors',
    anchor: 'behaviors',
    selectAvatar: true,
  },
  obs: {
    handle: 'vs-topbar-output',
    topic: 'obs',
    anchor: 'output-button',
  },
};

export function GettingStartedCard({ projectId }: { projectId: string }) {
  const { t } = useTranslation('editor');
  const project = useProjectDoc(projectId);
  const nodes = useSceneNodes();
  const behaviors = useAllBehaviors();
  const obs = useObsLink(projectId);
  const openHelp = useHelpStore((s) => s.openHelp);
  const [dismissed, setDismissed] = useState(() => readDismissed(projectId));
  useEffect(() => setDismissed(readDismissed(projectId)), [projectId]);

  const done = useMemo(
    () => gettingStartedDone(nodes, behaviors, obs.state === 'connected'),
    [nodes, behaviors, obs.state]
  );
  const allDone = GETTING_STARTED_STEPS.every((s) => done[s]);
  const isNew = isNewProject(project?.createdAt);

  // Finishing every step retires the card for good (in this browser).
  useEffect(() => {
    if (isNew && allDone && !dismissed) {
      writeDismissed(projectId, 'done');
      setDismissed('done');
    }
  }, [isNew, allDone, dismissed, projectId]);

  if (!isNew || dismissed || allDone) return null;

  const hide = () => {
    writeDismissed(projectId, 'hidden');
    setDismissed('hidden');
  };

  const showMe = (step: GettingStartedStep) => {
    const s = SHOW_ME[step];
    const store = useSelectionStore.getState();
    const storeLayout = useLayoutStore.getState();
    storeLayout.setLeftTab('scene');
    if (s.tab) storeLayout.flashBottomTab(s.tab);
    if (s.selectAvatar) {
      const avatar = nodes.find((n) => !n.remote && AVATAR_KINDS.has(n.kind));
      if (avatar) store.selectNode(avatar.id);
    }
    openHelp(s.topic, s.anchor);
    // After the tab switch has rendered the control.
    window.setTimeout(() => highlightControl(s.handle), 60);
  };

  // Only the buttons take the pointer: the rest lets clicks through to the
  // viewport and its gizmos underneath.
  const live = { pointerEvents: 'auto' } as const;

  return (
    <div
      className="vs-getting-started"
      role="region"
      aria-label={t('gettingStarted.title')}
      style={{
        position: 'absolute',
        left: 16,
        top: 16,
        width: 300,
        zIndex: 10,
        pointerEvents: 'none',
        background: 'rgba(30, 30, 30, 0.94)',
        border: '1px solid #3a3a3a',
        borderRadius: 8,
        padding: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        fontSize: 13,
        color: '#ddd',
        boxShadow: '0 6px 18px rgba(0,0,0,.4)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <strong style={{ flex: 1 }}>{t('gettingStarted.title')}</strong>
        <HelpButton
          topic="overview"
          anchor="first-session"
          tip={t('gettingStarted.help')}
          style={live}
        />
        <button
          type="button"
          className="vs-getting-started-hide"
          onClick={hide}
          aria-label={t('gettingStarted.hideLabel')}
          style={{
            ...live,
            height: 22,
            padding: '0 8px',
            fontSize: 12,
            background: '#2a2a2a',
            color: '#ccc',
            border: '1px solid #3a3a3a',
            borderRadius: 4,
            cursor: 'pointer',
          }}
        >
          {t('gettingStarted.hide')}
        </button>
      </div>
      <ol
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        {GETTING_STARTED_STEPS.map((step, i) => (
          <li
            key={step}
            data-done={done[step] || undefined}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: done[step] ? '#9bc090' : undefined,
            }}
          >
            <span
              aria-label={done[step] ? t('gettingStarted.done') : undefined}
              style={{
                width: 14,
                display: 'inline-flex',
                justifyContent: 'center',
                color: done[step] ? '#9bc090' : '#93b4f5',
              }}
            >
              {done[step] ? <Check size={14} /> : i + 1}
            </span>
            <span style={{ flex: 1 }}>{t(`gettingStarted.steps.${step}`)}</span>
            {!done[step] && (
              <button
                type="button"
                className={`vs-getting-started-show-${step}`}
                onClick={() => showMe(step)}
                style={{
                  ...live,
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: '#7aa7ff',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                {t('gettingStarted.showMe')}
              </button>
            )}
          </li>
        ))}
      </ol>
      <span style={{ fontSize: 11, color: '#888' }}>
        {t('gettingStarted.footer')}
      </span>
    </div>
  );
}
