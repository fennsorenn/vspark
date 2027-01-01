/** Calibration profiles of the Emotion Detection behavior: the user's face as
 *  one tracker sees it (@vspark/shared/emotionDetection). Project-wide, like
 *  variables, so they hang off the project; the behavior refers to a profile
 *  by id. */
import { field, model } from '@fennsorenn/mesh';

@model('emotion_profile', { parents: ['project'], ordered: false })
export class EmotionProfileModel {
  @field('uuid') id!: string;
  @field('uuid') projectId!: string;
}
