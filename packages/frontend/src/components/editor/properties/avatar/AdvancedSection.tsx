import type React from 'react';
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import { useEditorStore } from '../../../../store/editorStore';
import type { StageObject } from '../../../../store/editorStore';
import { commitNodePath } from '../../../../mesh/multiEdit';
import { PropSection } from '../PropSection';
import { SubHeading } from '../SubHeading';
import { UnderControl } from '../LabelRow';

const checkLabel: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontSize: 12,
  color: '#aaa',
  cursor: 'pointer',
  userSelect: 'none',
};

/** The Advanced section of an avatar: the forearm twist-bone options and
 *  the editor-only debug toggle. */
export function AdvancedSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  const { fbxDebugVisible, setFbxDebugVisible } = useEditorStore();
  const forced = node.properties?.forceTwistBone === true;
  return (
    <PropSection
      fold="avatar.advanced"
      title={t('avatar.advancedHeader')}
      defaultOpen={false}
    >
      <SubHeading
        help={
          <HelpButton
            topic="avatar"
            anchor="twist"
            tip={t('help.twist')}
            size={12}
          />
        }
      >
        {t('avatar.twistHeader')}
      </SubHeading>
      <UnderControl>
        <label style={checkLabel}>
          <input
            type="checkbox"
            className="vs-avatar-twist-force"
            checked={forced}
            onChange={(e) => {
              commitNodePath(
                node.id,
                'properties.forceTwistBone',
                e.target.checked
              );
            }}
          />
          {t('avatar.twistForce')}
        </label>
      </UnderControl>
      {forced && (
        <UnderControl>
          <label style={{ ...checkLabel, marginLeft: 20 }}>
            <input
              type="checkbox"
              className="vs-avatar-twist-exclude-sleeves"
              checked={node.properties?.excludeSleeves === true}
              onChange={(e) => {
                commitNodePath(
                  node.id,
                  'properties.excludeSleeves',
                  e.target.checked
                );
              }}
            />
            {t('avatar.twistExcludeSleeves')}
          </label>
        </UnderControl>
      )}
      <SubHeading>{t('avatar.debugHeader')}</SubHeading>
      <UnderControl>
        <label style={checkLabel}>
          <input
            type="checkbox"
            className="vs-avatar-fbx-debug"
            checked={fbxDebugVisible[node.id] ?? false}
            onChange={(e) => setFbxDebugVisible(node.id, e.target.checked)}
          />
          {t('avatar.showFbxModel')}
        </label>
      </UnderControl>
    </PropSection>
  );
}
