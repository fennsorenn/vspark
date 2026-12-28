import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import type { StageObject } from '../../../../store/editorStore';
import { commitNodePath } from '../../../../mesh/multiEdit';
import { sectionHeader } from '../styles';

/** Forearm twist-bone options of an avatar. */
export function ForearmTwistSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  return (
    <>
      {/* Forearm twist — avatar only */}
      {node.kind === 'avatar' && (
        <>
          <div
            style={{
              ...sectionHeader,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            {t('avatar.twistHeader')}
            <HelpButton topic="avatar" anchor="twist" tip={t('help.twist')} />
          </div>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 12,
              color: '#888',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            <input
              type="checkbox"
              checked={node.properties?.forceTwistBone === true}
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
          {node.properties?.forceTwistBone === true && (
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
                color: '#888',
                cursor: 'pointer',
                userSelect: 'none',
                marginLeft: 20,
              }}
            >
              <input
                type="checkbox"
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
          )}
        </>
      )}
    </>
  );
}
