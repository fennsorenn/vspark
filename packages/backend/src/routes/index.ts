import { Router } from 'express';
import projects from './projects.js';
import scenes from './scenes.js';
import sceneNodes from './scene-nodes.js';
import assets from './assets.js';
import behaviors from './behaviors.js';
import apiController from './api-controller.js';
import expressions from './expressions.js';
import cameraEffects from './camera-effects.js';
import composeLayers from './compose-layers.js';
import trackClips from './track-clips.js';
import logic from './logic.js';
import actions from './actions.js';
import presets from './presets.js';
import overliveAccounts from './overlive-accounts.js';
import overliveAuth from './overlive-auth.js';
import obsConnections from './obs-connections.js';
import signal from './signal.js';
import connections from './connections.js';
import meta from './meta.js';
import ui from './ui.js';
import learnedTracker from './learned-tracker.js';
import plugins from './plugins.js';
import pluginAuth from '../plugins/accounts/oauth.js';

const router: ReturnType<typeof Router> = Router();
router.use(projects);
router.use(plugins);
router.use(pluginAuth);
router.use(scenes);
router.use(sceneNodes);
router.use(assets);
router.use(behaviors);
router.use(apiController);
router.use(expressions);
router.use(cameraEffects);
router.use(composeLayers);
router.use(trackClips);
router.use(logic);
router.use(actions);
router.use(presets);
router.use(overliveAccounts);
router.use(overliveAuth);
router.use(obsConnections);
router.use(signal);
router.use(connections);
router.use(meta);
router.use(ui);
router.use(learnedTracker);

export { router as apiRoutes };
export {
  setVmcManager,
  setIFacialMocapManager,
  setBreathingManager,
  setManualCalibrationManager,
  setPoseStylizerManager,
  setBlendshapeLimiterManager,
  setEmotionDetectionManager,
  setLipsyncManager,
  setTrackingManager,
  setApiControllerManager,
  setWsSync,
} from './shared.js';
