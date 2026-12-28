import type React from 'react';
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import { useEditorStore } from '../../../../store/editorStore';
import type { StageObject } from '../../../../store/editorStore';
import { previewNodePath } from '../../../../mesh/writes';
import { commitNodePath } from '../../../../mesh/multiEdit';
import { useAssets } from '../../../../mesh/assets';
import { useFold } from '../../../../lib/folds';
import { SliderInput } from '../../numericInputs';
import { PropSection } from '../PropSection';
import { SubHeading } from '../SubHeading';
import { LabelRow, UnderControl } from '../LabelRow';
import { assetMetaForNode, liveOrMetaList } from '../assetMeta';

/** How many default-expression sliders show before "N more…". */
export const FACE_EXPRESSIONS_SHOWN = 5;

const linkBtn: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#93b4f5',
  fontSize: 12,
  cursor: 'pointer',
  padding: 0,
  textAlign: 'left',
};

/** The Face section of an avatar: its default expression (the first few
 *  sliders, the rest behind "N more…") and the read-only list of morph
 *  targets behind "Show list". Hidden until the model's lists are known. */
export function FaceSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  const { vrmExpressionsByNode, vrmMorphTargetsByNode } = useEditorStore();
  const assets = useAssets();
  const [allExprs, setAllExprs] = useFold('avatar.face.allExpressions', false);
  const [morphList, setMorphList] = useFold('avatar.face.morphList', false);
  const meta = assetMetaForNode(node.filePath, assets);
  const morphs = liveOrMetaList(
    vrmMorphTargetsByNode[node.id],
    meta,
    'morphTargets'
  );
  const exprs = liveOrMetaList(
    vrmExpressionsByNode[node.id],
    meta,
    'expressions'
  );
  if (morphs.length === 0 && exprs.length === 0) return null;
  const defaults = (node.properties?.defaultExpressions ?? {}) as Record<
    string,
    number
  >;
  const setDefaultExpr = (n: string, v: number, persist: boolean) => {
    // Keep 0 entries (don't delete) so the viewport keeps driving the
    // expression back to 0 — dropping the key would leave the last applied
    // weight stuck on the VRM.
    const path = `properties.defaultExpressions.${n}`;
    if (persist) commitNodePath(node.id, path, v);
    else previewNodePath(node.id, path, v);
  };
  const hidden = Math.max(0, exprs.length - FACE_EXPRESSIONS_SHOWN);
  const shown = allExprs ? exprs : exprs.slice(0, FACE_EXPRESSIONS_SHOWN);
  return (
    <PropSection
      fold="avatar.face"
      title={t('avatar.faceHeader')}
      defaultOpen={false}
      help={
        <HelpButton
          topic="avatar"
          anchor="expressions"
          tip={t('help.expressions')}
        />
      }
    >
      {exprs.length > 0 && (
        <>
          <SubHeading
            count={exprs.length}
            help={
              <HelpButton
                topic="avatar"
                anchor="expressions"
                tip={t('help.expressions')}
                size={12}
              />
            }
          >
            {t('avatar.defaultExpressionHeader')}
          </SubHeading>
          <UnderControl
            style={{ fontSize: 10, color: '#666', lineHeight: 1.4 }}
          >
            {t('avatar.defaultExpressionHint')}
          </UnderControl>
          {shown.map((n) => (
            <LabelRow
              key={n}
              label={
                <span
                  title={n}
                  style={{
                    fontFamily: 'monospace',
                    fontSize: 11,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {n}
                </span>
              }
            >
              <SliderInput
                value={defaults[n] ?? 0}
                min={0}
                max={1}
                step={0.01}
                precision={2}
                style={{ flex: 1, minWidth: 0 }}
                onChange={(v) => setDefaultExpr(n, v, false)}
                onCommit={(v) => setDefaultExpr(n, v, true)}
              />
            </LabelRow>
          ))}
          {hidden > 0 && (
            <UnderControl>
              <button
                className="vs-face-more-expressions"
                aria-expanded={allExprs}
                style={linkBtn}
                onClick={() => setAllExprs((o) => !o)}
              >
                {allExprs
                  ? t('avatar.fewerExpressions')
                  : t('avatar.moreExpressions', { count: hidden })}
              </button>
            </UnderControl>
          )}
        </>
      )}
      {morphs.length > 0 && (
        <>
          <SubHeading count={morphs.length}>
            {t('avatar.morphHeader')}
          </SubHeading>
          <UnderControl>
            <button
              className="vs-face-morph-list"
              aria-expanded={morphList}
              style={linkBtn}
              onClick={() => setMorphList((o) => !o)}
            >
              {morphList ? '▾ ' : '▸ '}
              {morphList
                ? t('avatar.hideMorphList')
                : t('avatar.showMorphList')}
            </button>
          </UnderControl>
          {morphList && (
            <div
              style={{
                background: '#111',
                border: '1px solid #222',
                borderRadius: 4,
                maxHeight: 160,
                overflowY: 'auto',
              }}
            >
              {morphs.map((n) => (
                <div
                  key={n}
                  style={{
                    padding: '3px 10px',
                    fontSize: 11,
                    color: '#aaa',
                    borderBottom: '1px solid #1a1a1a',
                    fontFamily: 'monospace',
                  }}
                >
                  {n}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </PropSection>
  );
}
