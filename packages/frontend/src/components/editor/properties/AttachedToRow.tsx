import { useState } from 'react';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Link2 } from 'lucide-react';
import type { StageObject } from '../../../store/editorTypes';
import { useSceneNode } from '../../../mesh/nodes';
import { HelpButton } from '../../../help/HelpButton';
import { BoneBodyMap, boneLabel, useBoneLookup } from '../BoneBodyMap';
import { detachFromBoneKeepPlace, reattachToBone } from '../boneReattach';
import { LabelRow } from './LabelRow';
import { parentElementId } from '../../../mesh/tree';

const btn: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  minWidth: 0,
  height: 22,
  padding: '0 6px',
  border: '1px solid #3a3a3a',
  borderRadius: 4,
  background: '#1e1e1e',
  color: '#e0e0e0',
  fontSize: 12,
  cursor: 'pointer',
};

/** "Attached to: Head ▾" for a node attached to a bone of its parent. The
 *  button opens the parent's body map (with a search for every bone) to pick
 *  another bone; Detach moves it to the scene's top level. Both keep the node
 *  where it is on screen (boneReattach.ts). Reads and writes the node's
 *  parent and boneAttachment only. */
export function AttachedToRow({ node }: { node: StageObject }) {
  const { t } = useTranslation(['properties', 'sceneGraph']);
  const [open, setOpen] = useState(false);
  const parent = useSceneNode(parentElementId(node));
  const bonesOf = useBoneLookup();
  const bone = node.boneAttachment;
  if (!bone || !parent) return null;
  const bones = bonesOf(parent);
  const name = boneLabel(t, bone);

  return (
    <div style={{ marginBottom: 8 }}>
      <LabelRow
        label={t('transform.attachedTo')}
        help={
          <HelpButton
            topic="scene"
            anchor="attach-bone"
            tip={t('sceneGraph:bones.help')}
            size={11}
          />
        }
      >
        <button
          type="button"
          className="vs-attached-to"
          style={{ ...btn, flex: 1, justifyContent: 'space-between' }}
          aria-expanded={open}
          disabled={!bones}
          title={
            bones
              ? t('transform.attachedToTip', { avatar: parent.name })
              : t('transform.attachedToNoBones', { avatar: parent.name })
          }
          onClick={() => setOpen((o) => !o)}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            <Link2 size={11} aria-hidden style={{ flexShrink: 0 }} />
            {name}
          </span>
          <ChevronDown size={12} aria-hidden style={{ flexShrink: 0 }} />
        </button>
        <button
          type="button"
          className="vs-attached-detach"
          style={btn}
          title={t('transform.detachTip')}
          onClick={() => {
            setOpen(false);
            void detachFromBoneKeepPlace(node.id);
          }}
        >
          {t('transform.detach')}
        </button>
      </LabelRow>
      {open && bones && (
        <BoneBodyMap
          avatarId={parent.id}
          bones={bones}
          mode="pick"
          current={bone}
          title={t('transform.attachedToMap', { avatar: parent.name })}
          style={{ marginTop: 6, borderRadius: 4, border: '1px solid #2a2a2a' }}
          onPick={(b) => {
            setOpen(false);
            if (b !== bone) void reattachToBone(node.id, parent.id, b);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
