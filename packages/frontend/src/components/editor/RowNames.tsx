/**
 * Tree-row titles that rename in place (see {@link ../EditableName} and
 * {@link ../../store/renameStore}).
 *
 * A click on the name of the row that is already open starts editing; on any
 * other row the click opens it as before. Only a single plain click counts: a
 * double click (`detail > 1`) or a Ctrl/Shift click is selection.
 */
import type { CSSProperties, MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { EditableName } from '../EditableName';
import {
  renameKey,
  useRenameStore,
  useRenaming,
} from '../../store/renameStore';
import { commitLogicPatch } from '../../mesh/logicWrites';
import { commitSceneRename } from '../../mesh/writes';
import { commitLayerPatch } from '../../mesh/layerWrites';

function startOnOpenRow(open: boolean, key: string) {
  return (e: MouseEvent) => {
    if (!open || e.detail > 1 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    // The row's own click would close or re-open it: this click renames.
    e.stopPropagation();
    useRenameStore.getState().start(key);
  };
}

const stop = () => useRenameStore.getState().stop();

export function LogicRowName({
  id,
  name,
  open,
  style,
}: {
  id: string;
  name: string;
  /** The graph is the one open in the canvas. */
  open: boolean;
  style?: CSSProperties;
}) {
  const { t } = useTranslation('sceneGraph');
  const key = renameKey.logic(id);
  const editing = useRenaming(key);
  return (
    <EditableName
      value={name}
      editing={editing}
      onCommit={(next) => commitLogicPatch(id, { name: next })}
      onDone={stop}
      ariaLabel={t('logic.nameLabel')}
      inputClassName="vs-logic-name-input"
      className="vs-logic-name"
      style={{ display: 'block', ...style }}
      onTextClick={startOnOpenRow(open, key)}
      title={open ? t('logic.renameHint') : undefined}
    />
  );
}

export function SceneRowName({
  id,
  name,
  open,
  style,
}: {
  id: string;
  name: string;
  /** The scene is the active one. */
  open: boolean;
  style?: CSSProperties;
}) {
  const { t } = useTranslation('sceneGraph');
  const key = renameKey.scene(id);
  const editing = useRenaming(key);
  return (
    <EditableName
      value={name}
      editing={editing}
      onCommit={(next) => commitSceneRename(id, next)}
      onDone={stop}
      ariaLabel={t('scenes.nameLabel')}
      inputClassName="vs-scene-name-input"
      className="vs-scene-name"
      style={style}
      onTextClick={startOnOpenRow(open, key)}
      title={open ? t('scenes.renameHint') : undefined}
    />
  );
}

/** A compose layer's name in its tree row. It turns into a field from the
 *  layer menu's "Rename…" or F2 (COMP-10); a click selects the row as before.
 *  Only the name is edited, not the kind line under it. */
export function ComposeLayerRowName({
  id,
  name,
  className,
  style,
}: {
  id: string;
  name: string;
  className?: string;
  style?: CSSProperties;
}) {
  const { t } = useTranslation('compose');
  const key = renameKey.layer(id);
  const editing = useRenaming(key);
  return (
    <EditableName
      value={name}
      editing={editing}
      onCommit={(next) => commitLayerPatch(id, { name: next })}
      onDone={stop}
      ariaLabel={t('tree.nameLabel')}
      inputClassName="vs-layer-name-input"
      className={className}
      style={style}
    />
  );
}
