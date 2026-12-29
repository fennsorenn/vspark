/**
 * The look of a 3D text node (themes plan phase 7): none, or a text look
 * with its values (`components.text.look`; the node's own colour is its
 * `color` value). 3D text draws what its renderer can (textLook3d.ts).
 */
import { useTranslation } from 'react-i18next';
import { textLookPath, textLookRef, type LookRef } from '@vspark/shared/looks';
import type { StageObject } from '../../store/editorTypes';
import { LookSection } from '../looks/LookSection';
import { useLooks } from '../../mesh/looks';
import { saveAsLook } from '../../mesh/lookActions';
import { previewNodePath } from '../../mesh/writes';
import { commitNodePath } from '../../mesh/multiEdit';
import { meshBatch } from '../../mesh/peer';
import { pickedLook } from './composeFrame';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export function Text3dLookSection({ node }: { node: StageObject }) {
  const { t: tl } = useTranslation('looks');
  const looks = useLooks();
  const tc = (node.components?.text ?? {}) as Record<string, unknown>;
  const ref = textLookRef(tc);
  const own = { template: str(tc.template), css: str(tc.css) };
  const path = (p: string) => `components.text.${textLookPath(p)}`;
  return (
    <LookSection
      kind="text"
      lookRef={ref}
      own={own}
      name={node.name}
      vsPrefix="vs-text3d"
      origin={{ kind: 'scene_node', id: node.id }}
      onPick={(id) => {
        const raw = tc.look;
        const cur =
          raw && typeof raw === 'object' ? (raw as LookRef) : undefined;
        const r = pickedLook(cur, own, id, looks);
        meshBatch(() => {
          commitNodePath(node.id, 'components.text.look', r.ref);
          // Without a look the node's colour was always set; with one it
          // follows the look until set again.
          if (!cur) commitNodePath(node.id, 'components.text.color', null);
          if (r.template !== undefined) {
            commitNodePath(node.id, 'components.text.template', r.template);
            commitNodePath(node.id, 'components.text.css', r.css ?? '');
          }
        });
      }}
      onNone={() => commitNodePath(node.id, 'components.text.look', null)}
      onWrite={(p, v) => commitNodePath(node.id, path(p), v)}
      onPreview={(p, v) => previewNodePath(node.id, path(p), v)}
      onSaveAsLook={async () => {
        const id = await saveAsLook({
          kind: 'text',
          name: node.name,
          ref,
          own,
          ownThemeName: tl('dock.ownThemeName'),
        });
        meshBatch(() => {
          commitNodePath(node.id, 'components.text.look', { id, vars: {} });
          commitNodePath(node.id, 'components.text.color', null);
        });
      }}
    />
  );
}
