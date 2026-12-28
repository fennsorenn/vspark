import type React from 'react';
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import { useEditorStore } from '../../../../store/editorStore';
import type { StageObject } from '../../../../store/editorStore';
import { previewNodePath } from '../../../../mesh/writes';
import { commitNodePath } from '../../../../mesh/multiEdit';
import { useAssets } from '../../../../mesh/assets';
import { SliderInput } from '../../numericInputs';
import { CollapsibleSection } from '../CollapsibleSection';
import { assetMetaForNode, liveOrMetaList } from '../assetMeta';
import { sectionHeader } from '../styles';

/** Morph targets and default expressions of an avatar, once its model is loaded. */
export function FaceSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  const { vrmExpressionsByNode, vrmMorphTargetsByNode } = useEditorStore();
  const assets = useAssets();
  return (
    <>
      {/* Morph targets + expressions — avatar only, shown once model is loaded */}
      {node.kind === 'avatar' &&
        (() => {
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
          const listStyle: React.CSSProperties = {
            background: '#111',
            border: '1px solid #222',
            borderRadius: 4,
            maxHeight: 160,
            overflowY: 'auto',
          };
          const itemStyle: React.CSSProperties = {
            padding: '3px 10px',
            fontSize: 11,
            color: '#aaa',
            borderBottom: '1px solid #1a1a1a',
            fontFamily: 'monospace',
          };
          return (
            <>
              {morphs.length > 0 && (
                <>
                  <div style={sectionHeader}>
                    {t('avatar.morphHeader')} ({morphs.length})
                  </div>
                  <div style={listStyle}>
                    {morphs.map((n) => (
                      <div key={n} style={itemStyle}>
                        {n}
                      </div>
                    ))}
                  </div>
                </>
              )}
              {exprs.length > 0 && (
                <CollapsibleSection
                  fold="avatar.defaultExpressionHeader"
                  title={t('avatar.defaultExpressionHeader')}
                  count={exprs.length}
                  extra={
                    <HelpButton
                      topic="avatar"
                      anchor="expressions"
                      tip={t('help.expressions')}
                    />
                  }
                >
                  <div
                    style={{
                      fontSize: 10,
                      color: '#555',
                      lineHeight: 1.4,
                      marginBottom: 6,
                    }}
                  >
                    {t('avatar.defaultExpressionHint')}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {exprs.map((n) => {
                      const defaults = (node.properties?.defaultExpressions ??
                        {}) as Record<string, number>;
                      const setDefaultExpr = (v: number, persist: boolean) => {
                        // Keep 0 entries (don't delete) so the viewport keeps
                        // driving the expression back to 0 — dropping the key
                        // would leave the last applied weight stuck on the VRM.
                        const path = `properties.defaultExpressions.${n}`;
                        if (persist) commitNodePath(node.id, path, v);
                        else previewNodePath(node.id, path, v);
                      };
                      return (
                        <div
                          key={n}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <span
                            style={{
                              fontSize: 11,
                              color: '#aaa',
                              fontFamily: 'monospace',
                              width: 110,
                              flexShrink: 0,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={n}
                          >
                            {n}
                          </span>
                          <SliderInput
                            value={defaults[n] ?? 0}
                            min={0}
                            max={1}
                            step={0.01}
                            precision={2}
                            style={{ flex: 1 }}
                            onChange={(v) => setDefaultExpr(v, false)}
                            onCommit={(v) => setDefaultExpr(v, true)}
                          />
                        </div>
                      );
                    })}
                  </div>
                </CollapsibleSection>
              )}
            </>
          );
        })()}
    </>
  );
}
