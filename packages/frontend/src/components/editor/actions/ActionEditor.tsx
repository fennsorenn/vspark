/**
 * Action editor — the main view of the Actions tab: the action selected in the
 * Actions list (left dock). A trigger → steps action shows its trigger, the
 * options the trigger supports, and its steps, each with its form. The
 * trigger is replaced and steps are added from the action drawer's cards;
 * "Change trigger" / "Add step" switch the drawer to triggers / steps
 * (decided: user, 2026-12-06). Then the graph controls (Open graph, Reset) and delete. All writes go
 * through the mesh (mesh/actions.ts).
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ACTION_KIND,
  STEP_MODES,
  actionKind,
  missingTypes,
  stepType,
  stepsOf,
  triggerType,
  hasUserCooldown,
  unmetInputs,
  type ActionSettings,
} from '@vspark/shared/actions';
import { useProjectStore } from '../../../store/projectStore';
import { useLogicViewStore } from '../../../store/logicViewStore';
import { useActionsViewStore } from '../../../store/actionsViewStore';
import {
  commitActionDelete,
  commitActionPatch,
  commitActionReset,
  commitActionSetting,
  previewActionSetting,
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
import { StepInputs, StepForm } from './StepForms';
import {
  CooldownField,
  CounterField,
  Field,
  RankField,
  isObj,
  type OnSetting,
} from './fields';
import { DraftNumber } from './draftInputs';
import { NameField, RenderBoundary, StatusBadges } from './parts';
import { stepKey, triggerKey } from './modelKeys';
import { buttonStyle, inputStyle } from './styles';
import './actions.css';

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
      style={{
        ...viewStyle,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#555',
        fontSize: 13,
      }}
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
  (p, v, o) =>
    onSetting(`${prefix}.${p}`, v, o);

function Section({
  title,
  className,
  children,
}: {
  title: ReactNode;
  className: string;
  children: ReactNode;
}) {
  return (
    <div
      className={className}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: 12,
        borderRadius: 7,
        background: '#13131d',
        border: '1px solid #22222f',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 12,
          color: '#ddd',
          minHeight: 22,
        }}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

/** A section's kicker ("TRIGGER", "STEPS"). */
const Kicker = ({ children }: { children: ReactNode }) => (
  <span
    style={{
      fontSize: 10,
      fontWeight: 600,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      color: '#7a7a90',
    }}
  >
    {children}
  </span>
);

const warnStyle: React.CSSProperties = { fontSize: 11, color: '#e0a040' };
const mutedStyle: React.CSSProperties = { fontSize: 11, color: '#777' };

function ComposedForm({
  action,
  onSetting,
}: {
  action: ActionRecord;
  onSetting: OnSetting;
}) {
  const { t } = useTranslation('actions');
  const setDrawerMode = useActionsViewStore((s) => s.setActionDrawerMode);
  const s = action.settings as ActionSettings;
  const trigger = isObj(s.trigger) ? s.trigger : null;
  const tType = trigger ? String(trigger.type ?? '') : '';
  const tdef = triggerType(tType);
  const options = isObj(s.options) ? s.options : {};
  const steps = stepsOf(s.steps).map((x) => (isObj(x) ? x : {}));
  const missing = missingTypes(s);
  const unmet = unmetInputs(s);
  const TriggerForm = TRIGGER_FORMS[tType];

  const removeStep = (i: number) =>
    onSetting(
      'steps',
      Object.fromEntries(
        steps.filter((_, j) => j !== i).map((st, j) => [String(j), st])
      )
    );

  const moveStep = (i: number, to: number) => {
    if (to < 0 || to >= steps.length) return;
    const next = [...steps];
    const [moved] = next.splice(i, 1);
    next.splice(to, 0, moved!);
    onSetting(
      'steps',
      Object.fromEntries(next.map((st, j) => [String(j), st]))
    );
  };

  return (
    <>
      <Section
        className="vs-action-trigger-card"
        title={
          <>
            <Kicker>{t('editor.trigger')}</Kicker>
            {tdef && (
              <span style={{ fontWeight: 600 }}>
                {tdef.icon} {t(triggerKey(tType, 'label'))}
              </span>
            )}
            {tdef && !tdef.plugin && (
              <HelpButton
                topic="actions"
                anchor={tType}
                tip={t(triggerKey(tType, 'description'))}
                size={11}
              />
            )}
            <span style={{ flex: 1 }} />
            <button
              className="vs-action-change-trigger"
              style={buttonStyle}
              title={t('editor.changeTriggerTip')}
              onClick={() => setDrawerMode('triggers')}
            >
              {trigger ? t('editor.changeTrigger') : t('editor.chooseTrigger')}{' '}
              ↓
            </button>
          </>
        }
      >
        {!trigger && <div style={mutedStyle}>{t('editor.noTrigger')}</div>}
        {missing.trigger && (
          <div style={warnStyle}>
            {t('editor.missingType', { type: missing.trigger })}
          </div>
        )}
        {trigger && TriggerForm && (
          <TriggerForm
            settings={trigger}
            onSetting={scoped(onSetting, 'trigger')}
          />
        )}
        {trigger && !TriggerForm && tdef?.form && (
          <SchemaForm
            form={tdef.form}
            action={{ ...action, settings: trigger }}
            onSetting={scoped(onSetting, 'trigger')}
          />
        )}
      </Section>

      {tdef && (
        <Section
          className="vs-action-options"
          title={<Kicker>{t('editor.options')}</Kicker>}
        >
          {tdef.rank && (
            <RankField
              value={options.minRank}
              onSetting={scoped(onSetting, 'options')}
            />
          )}
          <CooldownField
            value={options.cooldown}
            onSetting={scoped(onSetting, 'options')}
          />
          {hasUserCooldown(tdef) && (
            <Field
              label={t('form.userCooldown')}
              help={{ anchor: 'cooldown', tip: t('help.cooldown') }}
            >
              <DraftNumber
                className="vs-action-user-cooldown"
                value={
                  isObj(options.userCooldown) &&
                  typeof options.userCooldown.seconds === 'number'
                    ? options.userCooldown.seconds
                    : 0
                }
                min={0}
                onCommit={(v) => onSetting('options.userCooldown.seconds', v)}
              />
              <span>{t('form.seconds')}</span>
            </Field>
          )}
          <CounterField
            value={options.counter}
            onSetting={scoped(onSetting, 'options')}
            perUserAvailable={hasUserCooldown(tdef)}
          />
        </Section>
      )}

      <Section
        className="vs-action-steps"
        title={
          <>
            <Kicker>{t('editor.steps')}</Kicker>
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
            <HelpButton
              topic="actions"
              anchor="steps"
              tip={t('help.steps')}
              size={11}
            />
            <span style={{ flex: 1 }} />
            <button
              className="vs-action-add-step"
              style={buttonStyle}
              title={t('editor.addStepTip')}
              onClick={() => setDrawerMode('steps')}
            >
              + {t('editor.addStep')} ↓
            </button>
          </>
        }
      >
        {steps.length === 0 && (
          <div style={mutedStyle}>{t('editor.noStep')}</div>
        )}
        {steps.map((st, i) => {
          const type = String(st.type ?? '');
          const def = stepType(type);
          return (
            <div
              key={i}
              className={`ac-step vs-action-step vs-action-step-${i}`}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  color: '#ddd',
                }}
              >
                <span
                  style={{
                    minWidth: 18,
                    height: 18,
                    borderRadius: 9,
                    background: '#22223a',
                    color: '#99a',
                    fontSize: 10,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {i + 1}
                </span>
                <span style={{ fontWeight: 600 }}>
                  {def
                    ? `${def.icon} ${t(stepKey(type, 'label'))}`
                    : type
                      ? t('editor.missingType', { type })
                      : t('editor.noStepType')}
                </span>
                <span style={{ flex: 1 }} />
                {steps.length > 1 && (
                  <>
                    <button
                      className="vs-action-step-up"
                      style={buttonStyle}
                      disabled={i === 0}
                      title={t('editor.moveStepUp')}
                      aria-label={t('editor.moveStepUp')}
                      onClick={() => moveStep(i, i - 1)}
                    >
                      ↑
                    </button>
                    <button
                      className="vs-action-step-down"
                      style={buttonStyle}
                      disabled={i === steps.length - 1}
                      title={t('editor.moveStepDown')}
                      aria-label={t('editor.moveStepDown')}
                      onClick={() => moveStep(i, i + 1)}
                    >
                      ↓
                    </button>
                  </>
                )}
                <button
                  className="vs-action-remove-step"
                  style={{ ...buttonStyle, color: '#c66' }}
                  onClick={() => removeStep(i)}
                >
                  {t('editor.removeStep')}
                </button>
              </div>
              {missing.steps.includes(type) && (
                <div style={warnStyle}>{t('editor.missingPlugin')}</div>
              )}
              {def?.inputs?.length ? (
                <StepInputs
                  inputs={def.inputs}
                  settings={st}
                  trigger={trigger}
                  onSetting={scoped(onSetting, `steps.${i}`)}
                />
              ) : null}
              {def && (
                <StepForm
                  action={action}
                  settings={st}
                  trigger={trigger}
                  onSetting={scoped(onSetting, `steps.${i}`)}
                />
              )}
              {unmet.some((u) => u.step === i) && (
                <div style={warnStyle}>{t('editor.inputMissing')}</div>
              )}
            </div>
          );
        })}
      </Section>
    </>
  );
}

function Editor({
  action,
  graph,
}: {
  action: ActionRecord;
  graph: ReturnType<typeof useActionGraphs>[string] | undefined;
}) {
  const { t } = useTranslation('actions');
  const confirm = useConfirm();
  const setActiveLogic = useLogicViewStore((s) => s.setActiveLogic);
  const setActiveAction = useActionsViewStore((s) => s.setActiveAction);
  const def = actionKind(action.kind);
  const status = statusOf(action, graph);
  const setSetting = useSetSetting(action);
  const onSetting: OnSetting = (p, v, o) =>
    o?.preview ? previewActionSetting(action, p, v) : void setSetting(p, v);
  const composed = action.kind === ACTION_KIND;
  const tdef = composed
    ? triggerType(
        isObj(action.settings.trigger)
          ? action.settings.trigger.type
          : undefined
      )
    : undefined;

  const onReset = async () => {
    const ok = await confirm({
      message: t('confirm.reset', { name: action.name }),
      confirmLabel: t('row.reset'),
      danger: true,
    });
    if (ok) commitActionReset(action);
  };
  const onDelete = async () => {
    if (await commitActionDelete(action.id)) setActiveAction(null);
  };

  return (
    <div style={viewStyle}>
      <div
        className="vs-action-editor"
        style={{
          maxWidth: 640,
          padding: '20px 24px',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            paddingBottom: 10,
            borderBottom: '1px solid #20202c',
          }}
        >
          <span
            style={{
              width: 32,
              height: 32,
              flexShrink: 0,
              borderRadius: 7,
              background: '#1c1c30',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 17,
            }}
          >
            {composed ? (tdef?.icon ?? '⚡') : def?.icon}
          </span>
          <span
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 16,
              fontWeight: 600,
              color: '#e4e4ec',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {action.name}
          </span>
          <StatusBadges status={status} />
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              color: '#aaa',
              flexShrink: 0,
            }}
          >
            <input
              type="checkbox"
              className="vs-action-editor-enable"
              checked={action.enabled}
              onChange={(e) =>
                commitActionPatch(action.id, { enabled: e.target.checked })
              }
            />
            {t('editor.enabled')}
          </label>
        </div>

        <div
          className="vs-action-form"
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <NameField action={action} />
          {composed && <ComposedForm action={action} onSetting={onSetting} />}
          {!composed && def?.form && (
            <SchemaForm form={def.form} action={action} onSetting={onSetting} />
          )}
          {!composed && !def && (
            <div style={warnStyle}>
              {t('editor.missingType', { type: action.kind })}
            </div>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            paddingTop: 10,
            borderTop: '1px solid #262636',
          }}
        >
          <button
            className="vs-action-open-graph"
            onClick={() => graph && setActiveLogic(graph.id)}
            disabled={!graph}
            style={buttonStyle}
          >
            {t('row.openGraph')}
          </button>
          <button
            className="vs-action-reset"
            onClick={() => void onReset()}
            disabled={
              !status.modified &&
              !status.templateUpdateAvailable &&
              !status.missingGraph
            }
            title={t('row.resetTip')}
            style={buttonStyle}
          >
            {t('row.reset')}
          </button>
          <div style={{ flex: 1 }} />
          <button
            className="vs-action-delete"
            onClick={() => void onDelete()}
            style={{ ...buttonStyle, color: '#c66' }}
          >
            {t('row.delete')}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ActionEditor({
  projectId: propProjectId,
}: {
  projectId?: string;
}) {
  const { t } = useTranslation('actions');
  const storeProjectId = useProjectStore((s) => s.projectId);
  const projectId = propProjectId ?? storeProjectId ?? undefined;
  const activeId = useActionsViewStore((s) => s.activeActionId);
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
