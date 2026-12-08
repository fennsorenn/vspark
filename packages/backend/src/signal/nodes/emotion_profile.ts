import { SignalNode } from '@vspark/shared/signal';
import { Node } from '@vspark/shared/node';
import { valueIn, valueOut } from '@vspark/shared/node_decorators';
import { getMeshCollection } from '../../mesh/index.js';

/**
 * A calibration profile of the project (`emotion_profile` document) by id. The
 * id is wired in from a `settings` node reading the behavior's `profileId`, so
 * which profile the detection uses is visible on the graph. Read live on each
 * pull: a new capture reaches the detection without a graph rebuild.
 */
@SignalNode({
  label: 'Emotion Profile',
  description:
    "A face calibration of the project: the user's face as one tracker sees it, recorded per emotion. Feeds Emotion Detect.",
  tags: ['calibration'],
  color: '#9f4a7a',
})
export class EmotionProfileNode extends Node {
  static readonly kind = 'emotion_profile';

  @valueIn('profileId', 'Any') profileId!: () => unknown;

  @valueOut('profile', 'Any')
  profile = (): unknown => {
    const id = this.profileId();
    if (typeof id !== 'string' || id === '') return undefined;
    return getMeshCollection('emotion_profile')?.get(id);
  };
}
