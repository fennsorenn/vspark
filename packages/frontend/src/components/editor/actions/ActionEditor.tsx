/**
 * Action editor — the main view of the Actions tab: the action selected in the
 * Actions list (left dock). A trigger → steps action shows its trigger, the
 * options the trigger supports, and its steps, each with its form; slots are
 * changed through the action drawer ("Change trigger", "Change step", "Add
 * step"). Then the graph controls (Open graph, Reset) and delete. All writes go
 * through the mesh (mesh/actions.ts).
 */
import { useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ACTION_KIND,
  STEP_MODES,
  actionKind,
  missingTypes,
  stepType,
  stepsOf,
  triggerType,
  unmetInputs,
  type ActionSettings,
  type PayloadField,
} from '@vspark/shared/actions';
import { useEditorStore, type ActionSlot } from '../../../store/editorStore';
import {
  commitActionDelete,
  commitActionPatch,
  commitActionReset,
  commitActionSetting,
  editRebuildsGraph,
  statusOf,
  useActionGraphs,
  useProjectActions,
  type ActionRecord,
} from '../../../mesh/actions';
import { HelpButton } from '../../../help/HelpButton';
import { useConfirm } from '../../DialogProvider';
import { SchemaForm } from './SchemaForm';
import { TRIGGER_FORMS } from './TriggerForms';
import { InputBindings, StepForm } from './StepForms';
import { CooldownField, CounterField, Field, RankField, isObj, type OnSetting } from './fields';
import { DraftNumber } from './draftInputs';
import { NameField, RenderBoundary, StatusBadges } from './parts';
import { stepKey, triggerKey } from './modelKeys';
import { buttonStyle, inputStyle } from './styles';

const viewStyle: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  overflowY: 'auto',
  background: '#0e0e14',
  // The main view doesn't inherit the docks' font (SceneGraph sets it).
  fontFamily: 'system-ui, sans-serif',
};

function Empty({ text }: { text: string }) {
  return (
    <div
      className="vs-action-editor-empty"
      style={{ ...viewStyle, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#555', fontSize: 13 }}
    >
      {text}
    </div>
  );
}

/**
 * Write one setting of `action`. A shape edit (it rebuilds the graph) on a
 * graph the user modified asks first, because the rebuild discards the graph
 * edits (decided in the Actions plan).
 */
export function useSetSetting(action: ActionRecord | undefined) {
  const { t } = useTranslation('actions');
  const confirm = useConfirm();
  const graphs = useActionGraphs();
  return async (path: string, value: unknown): Promise<boolean> => {
    if (!action) return false;
    const status = statusOf(action, graphs[action.id]);
    if (editRebuildsGraph(action, path, value) && status.modified) {
      const ok = await confirm({
        message: t('confirm.rebuild', { name: action.name }),
        confirmLabel: t('confirm.rebuildConfirm'),
        danger: true,
      });
      if (!ok) return false;
    }
    commitActionSetting(action, path, value);
    return true;
  };
}

const scoped =
  (onSetting: OnSetting, prefix: string): OnSetting =>
  (p, v) =>
    onSetting(`${prefix}.${p}`, v);

function Section({ title, className, highlight, children }: { title: ReactNode; className: string; highlight?: boolean; children: ReactNode }) {
  return (
    <div
      className={className}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        padding: 10,
        borderRadius: 6,
        background: '#12121c',
        border: `1px solid ${highlight ? '#4a90d9' : '#22222f'}`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#aaa' }}>{title}</div>
      {children}
    </div>
  );
}

const warnStyle: React.CSSProperties = { fontSize: 11, color: '#e0a040' };

function SlotHint({ slot }: { slot: ActionSlot }) {
  const { t } = useTranslation('actions');
  const setActionSlot = useEditorStore((s) => s.setActionSlot);
  return (
    <div className="vs-action-slot-hint" style={{ fontSize: 11, color: '#8ab4e8', display: 'flex', gap: 6, alignItems: 'center' }}>
      {t(slot.slot === 'trigger' ? 'editor.pickTrigger' : 'editor.pickStep')}
      <button className="vs-action-slot-cancel" style={buttonStyle} onClick={() => setActionSlot(null)}>
        {t('editor.cancel')}
      </button>
    </div>
  );
}

function ComposedForm({ action, onSetting }: { action: ActionRecord; onSetting: OnSetting }) {
  const { t } = useTranslation('actions');
  const slot = useEditorStore((s) => s.actionSlot);
  const setActionSlot = useEditorStore((s) => s.setActionSlot);
  const s = action.settings as ActionSettings;
  const trigger = isObj(s.trigger) ? s.trigger : null;
  const tType = trigger ? String(trigger.type ?? '') : '';
  const tdef = triggerType(tType);
  const provides: readonly PayloadField[] = tdef?.provides ?? [];
  const options = isObj(s.options) ? s.options : {};
  const steps = stepsOf(s.steps).map((x) => (isObj(x) ? x : {}));
  const missing = missingTypes(s);
  const unmet = unmetInputs(s);
  const mySlot = slot?.actionId === action.id ? slot : null;
  const TriggerForm = TRIGGER_FORMS[tType];

  // Esc abandons a pending slot choice.
  useEffect(() => {
    if (!mySlot) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setActionSlot(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mySlot, setActionSlot]);

  const removeStep = (i: number) =>
    onSetting(
      'steps',
      Object.fromEntries(steps.filter((_, j) => j !== i).map((st, j) => [String(j), st]))
    );

  return (
    <>
      <Section
        className="vs-action-trigger-card"
        highlight={mySlot?.slot === 'trigger'}
        title={
          <>
            <span>{t('editor.trigger')}</span>
            {tdef && (
              <span style={{ color: '#ddd' }}>
                {tdef.icon} {t(triggerKey(tType, 'label'))}
              </span>
            )}
            {tdef && !tdef.plugin && <HelpButton topic="actions" anchor={tType} tip={t(triggerKey(tType, 'description'))} size={11} />}
            <span style={{ flex: 1 }} />
            <button className="vs-action-change-trigger" style={buttonStyle} onClick={() => setActionSlot({ actionId: action.id, slot: 'trigger' })}>
              {trigger ? t('editor.changeTrigger') : t('editor.chooseTrigger')}
            </button>
          </>
        }
      >
        {mySlot?.slot === 'trigger' && <SlotHint slot={mySlot} />}
        {!trigger && <div style={{ fontSize: 11, color: '#777' }}>{t('editor.noTrigger')}</div>}
        {missing.trigger && <div style={warnStyle}>{t('editor.missingType', { type: missing.trigger })}</div>}
        {trigger && TriggerForm && <TriggerForm settings={trigger} onSetting={scoped(onSetting, 'trigger')} />}
        {trigger && !TriggerForm && tdef?.form && (
          <SchemaForm form={tdef.form} action={{ ...action, settings: trigger }} onSetting={scoped(onSetting, 'trigger')} />
        )}
      </Section>

      {tdef && (
        <Section className="vs-action-options" title={<span>{t('editor.options')}</span>}>
          {provides.includes('rank') && <RankField value={options.minRank} onSetting={scoped(onSetting, 'options')} />}
          <CooldownField value={options.cooldown} onSetting={scoped(onSetting, 'options')} />
          {provides.includes('user') && (
            <Field label={t('form.userCooldown')} help={{ anchor: 'cooldown', tip: t('help.cooldown') }}>
              <DraftNumber
                className="vs-action-user-cooldown"
                value={isObj(options.userCooldown) && typeof options.userCooldown.seconds === 'number' ? options.userCooldown.seconds : 0}
                min={0}
                onCommit={(v) => onSetting('options.userCooldown.seconds', v)}
              />
              <span>{t('form.seconds')}</span>
            </Field>
          )}
          <CounterField value={options.counter} onSetting={scoped(onSetting, 'options')} />
        </Section>
      )}

      <Section
        className="vs-action-steps"
        highlight={mySlot?.slot === 'newStep'}
        title={
          <>
            <span>{t('editor.steps')}</span>
            {steps.length > 1 && (
              <select
                className="vs-action-step-mode"
                value={s.stepMode === 'cycle' ? 'cycle' : 'all'}
                onChange={(e) => onSetting('stepMode', e.target.value)}
                style={inputStyle}
              >
                {STEP_MODES.map((m) => (
                  <option key={m} value={m}>
                    {t(`stepMode.${m}`)}
                  </option>
                ))}
              </select>
            )}
            <HelpButton topic="actions" anchor="steps" tip={t('help.steps')} size={11} />
          </>
        }
      >
        {steps.length === 0 && <div style={{ fontSize: 11, color: '#777' }}>{t('editor.noStep')}</div>}
        {steps.map((st, i) => {
          const type = String(st.type ?? '');
          const def = stepType(type);
          const isSlot = mySlot?.slot === 'step' && mySlot.index === i;
          return (
            <div
              key={i}
              className={`vs-action-step vs-action-step-${i}`}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                padding: 8,
                borderRadius: 4,
                background: '#10101a',
                border: `1px solid ${isSlot ? '#4a90d9' : 'transparent'}`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#ddd' }}>
                {steps.length > 1 && <span style={{ color: '#777' }}>{i + 1}.</span>}
                <span>{def ? `${def.icon} ${t(stepKey(type, 'label'))}` : type ? t('editor.missingType', { type }) : t('editor.noStepType')}</span>
                <span style={{ flex: 1 }} />
                <button
                  className="vs-action-change-step"
                  style={buttonStyle}
                  onClick={() => setActionSlot({ actionId: action.id, slot: 'step', index: i })}
                >
                  {t('editor.changeStep')}
                </button>
                <button className="vs-action-remove-step" style={{ ...buttonStyle, color: '#c66' }} onClick={() => removeStep(i)}>
                  {t('editor.removeStep')}
                </button>
              </div>
              {isSlot && mySlot && <SlotHint slot={mySlot} />}
              {missing.steps.includes(type) && <div style={warnStyle}>{t('editor.missingPlugin')}</div>}
              {def && <StepForm action={action} settings={st} provides={provides} onSetting={scoped(onSetting, `steps.${i}`)} />}
              {def?.inputs?.length ? (
                <InputBindings inputs={def.inputs} settings={st} provides={provides} onSetting={scoped(onSetting, `steps.${i}`)} />
              ) : null}
              {unmet.some((u) => u.step === i) && <div style={warnStyle}>{t('editor.inputMissing')}</div>}
            </div>
          );
        })}
        {mySlot?.slot === 'newStep' && <SlotHint slot={mySlot} />}
        <div>
          <button className="vs-action-add-step" style={buttonStyle} onClick={() => setActionSlot({ actionId: action.id, slot: 'newStep' })}>
            + {t('editor.addStep')}
          </button>
        </div>
      </Section>
    </>
  );
}

function Editor({ action, graph }: { action: ActionRecord; graph: ReturnType<typeof useActionGraphs>[string] | undefined }) {
  const { t } = useTranslation('actions');
  const confirm = useConfirm();
  const setActiveLogic = useEditorStore((s) => s.setActiveLogic);
  const setActiveAction = useEditorStore((s) => s.setActiveAction);
  const def = actionKind(action.kind);
  const status = statusOf(action, graph);
  const setSetting = useSetSetting(action);
  const onSetting: OnSetting = (p, v) => void setSetting(p, v);
  const composed = action.kind === ACTION_KIND;
  const tdef = composed ? triggerType(isObj(action.settings.trigger) ? action.settings.trigger.type : undefined) : undefined;

  const onReset = async () => {
    const ok = await confirm({ message: t('confirm.reset', { name: action.name }), confirmLabel: t('row.reset'), danger: true });
    if (ok) commitActionReset(action);
  };
  const onDelete = async () => {
    if (await commitActionDelete(action.id)) setActiveAction(null);
  };

  return (
    <div style={viewStyle}>
      <div className="vs-action-editor" style={{ maxWidth: 600, padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 16 }}>{composed ? (tdef?.icon ?? '⚡') : def?.icon}</span>
          <span
            style={{ flex: 1, minWidth: 0, fontSize: 14, color: '#ddd', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {action.name}
          </span>
          <StatusBadges status={status} />
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#aaa' }}>
          <input
            type="checkbox"
            className="vs-action-editor-enable"
            checked={action.enabled}
            onChange={(e) => commitActionPatch(action.id, { enabled: e.target.checked })}
          />
          {t('editor.enabled')}
        </label>

        <div className="vs-action-form" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <NameField action={action} />
          {composed && <ComposedForm action={action} onSetting={onSetting} />}
          {!composed && def?.form && <SchemaForm form={def.form} action={action} onSetting={onSetting} />}
          {!composed && !def && <div style={warnStyle}>{t('editor.missingType', { type: action.kind })}</div>}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingTop: 10, borderTop: '1px solid #262636' }}>
          <button className="vs-action-open-graph" onClick={() => graph && setActiveLogic(graph.id)} disabled={!graph} style={buttonStyle}>
            {t('row.openGraph')}
          </button>
          <button
            className="vs-action-reset"
            onClick={() => void onReset()}
            disabled={!status.modified && !status.templateUpdateAvailable && !status.missingGraph}
            title={t('row.resetTip')}
            style={buttonStyle}
          >
            {t('row.reset')}
          </button>
          <div style={{ flex: 1 }} />
          <button className="vs-action-delete" onClick={() => void onDelete()} style={{ ...buttonStyle, color: '#c66' }}>
            {t('row.delete')}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ActionEditor({ projectId: propProjectId }: { projectId?: string }) {
  const { t } = useTranslation('actions');
  const storeProjectId = useEditorStore((s) => s.projectId);
  const projectId = propProjectId ?? storeProjectId ?? undefined;
  const activeId = useEditorStore((s) => s.activeActionId);
  const actions = useProjectActions(projectId);
  const graphs = useActionGraphs();
  const action = actions.find((a) => a.id === activeId);
  if (!action) return <Empty text={t('editor.empty')} />;
  return (
    <RenderBoundary key={action.id} fallback={<Empty text={t('rowError')} />}>
      <Editor action={action} graph={graphs[action.id]} />
    </RenderBoundary>
  );
}
