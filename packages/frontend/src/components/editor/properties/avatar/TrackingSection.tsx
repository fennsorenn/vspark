import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../../../help/HelpButton';
import type { StageObject } from '../../../../store/editorTypes';
import { TrackingMixSection } from '../../TrackingMix';
import { PropSection } from '../PropSection';
import { PoseFilterSection } from './PoseFilterSection';

/** The Tracking section of an avatar: how tracked motion is shaped (motion
 *  filter) and how strongly each source drives the avatar (tracking mix). */
export function TrackingSection({ node }: { node: StageObject }) {
  const { t } = useTranslation('properties');
  return (
    <PropSection
      fold="avatar.tracking"
      title={t('avatar.trackingHeader')}
      defaultOpen={false}
      help={
        <HelpButton topic="avatar" anchor="tracking" tip={t('help.tracking')} />
      }
    >
      <PoseFilterSection node={node} />
      <TrackingMixSection node={node} />
    </PropSection>
  );
}
