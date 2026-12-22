import { createServer } from 'http';
import { existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { currentPairingCode, onPairingCode } from './auth/clients.js';
import { publishStatus } from './mesh/status.js';
import { createApp } from './app.js';
import {
  networkSettings,
  unknownNetworkEntries,
  upgradeAllowed,
} from './localAccess.js';
import { runMigrations, getDb, closeDb } from './db/index.js';
import {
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
} from './routes/index.js';
import { initUpdateChecker, getInstallDir } from './routes/update.js';
import { WSSync } from './ws/index.js';
import { VmcManager } from './behaviors/vmc_receiver/manager.js';
import { IFacialMocapManager } from './behaviors/ifacialmocap_receiver/manager.js';
import { BreathingManager } from './behaviors/breathing/manager.js';
import { ManualCalibrationManager } from './behaviors/manual_calibration/manager.js';
import { PoseStylizerManager } from './behaviors/pose_stylizer/manager.js';
import { BlendshapeLimiterManager } from './behaviors/blendshape_limiter/manager.js';
import { EmotionDetectionManager } from './behaviors/emotion_detection/manager.js';
import { LipsyncManager } from './behaviors/lipsync/manager.js';
import { canCapturePipeWire } from './behaviors/lipsync/pipewireCapture.js';
import { TrackingManager } from './behaviors/mediapipe_tracker/manager.js';
import { ApiControllerManager } from './behaviors/api_controller/manager.js';
import { initPoseBroadcast } from './signal/nodes/pose_broadcast.js';
import { broadcastBus } from './broadcast/bus.js';
import { initBlendshapesBroadcast } from './signal/nodes/blendshapes_broadcast.js';
import {
  initIkBroadcast,
  setIkStreamForwarder,
} from './signal/nodes/ik_broadcast.js';
import { startClipLifecycle } from './track_clips/lifecycle.js';
import { startMediaEvents } from './track_clips/mediaEvents.js';
import { startAutoplayAnchor } from './media_control/autoplay.js';
import { runtimeOverrideManager } from './runtime_overrides/manager.js';
import { dataChannelManager } from './data_channels/manager.js';
import { spawnManager } from './spawn/manager.js';
import { sync } from './sync/index.js';
import { SYNC_MESSAGE_KIND, type SyncEnvelope } from '@vspark/shared/sync';
import './sync/resources.js';
import { initIdentity } from './multiplayer/identity.js';
import {
  initBackendMesh,
  getMeshPeer,
  getMeshCollection,
  meshUpgrade,
} from './mesh/index.js';
import { ServerMeshTransport } from './mesh/serverMeshTransport.js';
import { initMeshCollab } from './mesh/collab.js';
import { initMeshShares } from './mesh/shares.js';
import { initMeshStreams } from './mesh/streams.js';
import { initMeshAssets } from './mesh/assets.js';
import { pruneExpiredGrants } from './multiplayer/peers.js';
import { multiplayerManager } from './multiplayer/manager.js';
import { resolveRendezvousUrl } from './multiplayer/config.js';
import { clientMeshRelay } from './multiplayer/clientMeshRelay.js';
import { createMcpHttpRouter } from './mcp/http.js';
import { AssistantManager } from './assistant/manager.js';
import {
  OutputWindowManager,
  createElectronLauncher,
  type ComposeSceneDoc,
} from './output_window/manager.js';
import {
  ensureDownloadedRuntime,
  installDir,
  sourceRuntime,
} from './output_window/runtime.js';
import electronRuntime from '@vspark/output-window/runtime-info.cjs';
import {
  hydrateContainmentIndex,
  applyDocToIndex,
} from './sync/containmentIndex.js';
import type {
  LipsyncInputMessage,
  TrackingInputMessage,
  AvatarExpressionsReportMessage,
  ClientHelloMessage,
  TrackingMix,
} from '@vspark/shared';

const __dirname = dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT) || 3001;

const wsSync = new WSSync();
const app = createApp({ wsSync });

// MCP server over Streamable HTTP at /mcp. Tools call back into this same
// backend over loopback, so the MCP path exercises the real REST surface.
app.use('/mcp', createMcpHttpRouter(`http://127.0.0.1:${PORT}`));

// In-app assistant agent (consumes the MCP via an in-memory transport).
const assistantManager = new AssistantManager(
  wsSync,
  `http://127.0.0.1:${PORT}`
);

const server = createServer(app);

// Mirrors the bundle check in createApp — used below to decide whether to open
// a browser once the server is listening.
const PUBLIC_DIR = join(__dirname, 'public');

/** Where OBS (on this machine) reaches the viewer: served by this backend when
 *  bundled; in dev it lives on Vite. */
function resolveViewerOrigin(): string {
  return (
    process.env.VSPARK_VIEWER_ORIGIN ??
    (existsSync(PUBLIC_DIR)
      ? `http://localhost:${PORT}`
      : `http://localhost:${process.env.VITE_DEV_PORT || 5173}`)
  );
}

// Off-screen OBS window-capture outputs; created in start(), stopped on exit.
let outputWindows: OutputWindowManager | null = null;
/** Set once the OBS connections are up: asks OBS to look for a newly shown
 *  output window (obs/windowCapture.ts). A window shown before that is covered
 *  when the connection identifies. */
let onOutputWindowOpened: ((projectId: string, title: string) => void) | null =
  null;

server.on('upgrade', (req, socket, head) => {
  if (!upgradeAllowed(req, socket)) return;
  if (req.url?.startsWith('/ws')) {
    wsSync.upgrade(req, socket, head);
  } else if (req.url?.startsWith('/mesh')) {
    meshUpgrade(req, socket, head);
  }
});

async function start() {
  await runMigrations();

  setWsSync(wsSync);
  // Live containment index: hydrate the scene-node tree + keep it current from
  // document ops. Registered BEFORE the share forwarder so the index is updated
  // before fan-out resolves owning roots.
  hydrateContainmentIndex();
  sync.onDocument(applyDocToIndex);
  // Multiplayer identity (Phase 5): load/generate this server's Ed25519 peer id
  // and clear any expired auto-accept grants.
  initIdentity();
  pruneExpiredGrants();
  // Mesh store (parallel-run): hydrate collections + serve tabs on /mesh.
  // The legacy sync/multiplayer paths stay live until features migrate over.
  initBackendMesh();
  // Live collab streams (pose/preview frames) over the mesh preview channel;
  // remote frames for our collab scenes bridge back onto /ws. Asset follow-up
  // watches scene_node docs for unresolvable file paths (mesh/assets.ts).
  {
    const mp = getMeshPeer();
    if (mp) {
      initMeshStreams(mp, (kind, payload) => wsSync.broadcast(kind, payload));
      const sceneNodes = getMeshCollection('scene_node');
      if (sceneNodes) initMeshAssets(mp, sceneNodes);
    }
  }
  // Files dropped into a project's uploads folder by hand become asset_file
  // documents (assets/store.ts). Pages read the file list from the mesh, so
  // the scan no longer runs when a page lists the files: run it at start, and
  // again for a project whenever its folder changes (assets/uploadsWatcher.ts).
  {
    const { discoverAssets, UPLOADS_DIR } = await import('./routes/shared.js');
    const { watchUploads } = await import('./assets/uploadsWatcher.js');
    const ids = getDb()
      .prepare('SELECT id FROM projects WHERE owner_peer_id IS NULL')
      .all() as { id: string }[];
    for (const { id } of ids)
      try {
        discoverAssets(id);
      } catch (e) {
        console.warn(`[assets] scan of ${id} failed: ${(e as Error).message}`);
      }
    // Only own projects: a joined project's files are the host's. (Prepared
    // per call: the db wrapper finalizes a statement after it ran.)
    watchUploads(UPLOADS_DIR, {
      onProject: (id) => {
        const own = getDb()
          .prepare(
            'SELECT 1 FROM projects WHERE id = ? AND owner_peer_id IS NULL'
          )
          .get(id);
        if (own) discoverAssets(id);
      },
    });
  }
  // OBS window capture: one off-screen output window per compose scene that has
  // it enabled, kept in step with live compose-layer changes.
  {
    const composeLayers = getMeshCollection('compose_layer');
    if (composeLayers) {
      const { isProjectActive, onProjectActivation } =
        await import('./projects/activation.js');
      const viewerOrigin = resolveViewerOrigin();
      // From source Electron is in node_modules; the packaged release downloads
      // the pinned, checksum-verified build on first use into <install>/runtime.
      const fromSource = sourceRuntime();
      const mgr = new OutputWindowManager({
        viewerOrigin,
        launcher: fromSource ? createElectronLauncher(fromSource) : null,
        prepareLauncher: fromSource
          ? undefined
          : async (onProgress) =>
              createElectronLauncher(
                await ensureDownloadedRuntime({
                  version: electronRuntime.version,
                  checksums: electronRuntime.checksums,
                  cacheDir:
                    process.env.VSPARK_RUNTIME_DIR ??
                    join(installDir, 'runtime'),
                  mainScript: join(installDir, 'output-window', 'main.cjs'),
                  onProgress,
                })
              ),
        onStatus: (status) =>
          publishStatus('output_window', 'main', { ...status }),
        onWindowOpened: (window, projectId) =>
          onOutputWindowOpened?.(projectId, window.title),
        isProjectActive,
      });
      outputWindows = mgr;
      publishStatus('output_window', 'main', { ...mgr.status });
      const resync = () =>
        outputWindows?.setScenes(
          composeLayers.all() as unknown as ComposeSceneDoc[]
        );
      let pending: ReturnType<typeof setTimeout> | null = null;
      composeLayers.observe('**', () => {
        if (pending) return;
        pending = setTimeout(() => {
          pending = null;
          resync();
        }, 250);
      });
      resync();
      // Switching a project off closes its scenes' windows; on, opens them.
      onProjectActivation(() => resync());
      // Audio mode `app`: the project's transparent audio window.
      const { setAudioWindowSink } = await import('./audio_output/manager.js');
      setAudioWindowSink((ids) => outputWindows?.setAudioProjects(ids));
    }
  }
  // Connect to the rendezvous. Defaults to the public instance (see
  // multiplayer/config.ts); set MULTIPLAYER_RENDEZVOUS_URL to override, or to
  // an empty string to disable multiplayer.
  multiplayerManager.init(
    resolveRendezvousUrl(),
    process.env.MULTIPLAYER_DISPLAY_NAME,
    (kind, payload) => wsSync.broadcast(kind, payload)
  );
  // Ride the WebRTC server mesh (when multiplayer is enabled): backend mesh
  // peers reach each other over the same data channels, namespaced so legacy
  // collab traffic and mesh wire messages coexist during the migration.
  {
    const serverMesh = multiplayerManager.getServerMesh();
    const meshPeer = getMeshPeer();
    if (serverMesh && meshPeer) {
      meshPeer.addTransport(new ServerMeshTransport(serverMesh));
      // Collab links: standing grants + mutual subscriptions, re-armed on
      // every connect (snapshot-on-subscribe replaces the legacy reconcile).
      initMeshCollab(meshPeer);
      // Object shares: mirror persisted share grants into the mesh + prune
      // placed-object subscriptions when their owner drops (§9 step D).
      initMeshShares(meshPeer);
    }
  }
  // Unified sync layer: producer hub over the shared WS transport.
  // Inert until resources register + routes emit (phased migration).
  sync.init(wsSync);
  initPoseBroadcast(wsSync);
  initBlendshapesBroadcast(wsSync);
  initIkBroadcast(wsSync);
  // Mirror runtime WS broadcasts (Set Data, overrides, spawn, media) to collab
  // peers — the relay filters by kind.
  wsSync.setCollabRelay((kind, payload) =>
    multiplayerManager.relayCollabRuntime(kind, payload)
  );
  // Forward shared avatars' live pose/blendshapes/IK to subscriber peers.
  broadcastBus.setStreamForwarder((kind, nodeId, payload) =>
    multiplayerManager.forwardStream(kind, nodeId, payload)
  );
  // Tracking Mix weights come from the avatar node's mesh doc — overlay-aware,
  // so a mixer slider drag (preview channel) reweights live tracking at once.
  broadcastBus.setTrackingMixReader(
    (nodeId) =>
      (
        getMeshCollection('scene_node')?.get(nodeId)?.properties as
          | { trackingMix?: TrackingMix }
          | undefined
      )?.trackingMix
  );
  setIkStreamForwarder((kind, nodeId, payload) =>
    multiplayerManager.forwardStream(kind, nodeId, payload)
  );
  initUpdateChecker(getInstallDir(), wsSync);

  const vmcManager = new VmcManager(wsSync);
  setVmcManager(vmcManager);

  const ifacialMocapManager = new IFacialMocapManager(wsSync);
  setIFacialMocapManager(ifacialMocapManager);

  const breathingManager = new BreathingManager();
  setBreathingManager(breathingManager);

  const manualCalibrationManager = new ManualCalibrationManager();
  setManualCalibrationManager(manualCalibrationManager);

  const poseStylizerManager = new PoseStylizerManager();
  setPoseStylizerManager(poseStylizerManager);

  const blendshapeLimiterManager = new BlendshapeLimiterManager();
  setBlendshapeLimiterManager(blendshapeLimiterManager);

  const emotionDetectionManager = new EmotionDetectionManager();
  setEmotionDetectionManager(emotionDetectionManager);

  const lipsyncManager = new LipsyncManager();
  setLipsyncManager(lipsyncManager);
  // Whether the lipsync behavior can offer its server-side PipeWire input.
  publishStatus('capabilities', 'main', {
    pipewireLipsync: canCapturePipeWire(),
  });

  const trackingManager = new TrackingManager(wsSync);
  setTrackingManager(trackingManager);

  const apiControllerManager = new ApiControllerManager();
  setApiControllerManager(apiControllerManager);

  // Clip lifecycle. There is no playhead to own: it is derived from the
  // clip_playback document, so this only starts the autoplay clips and sweeps
  // for ones that have run past their duration. Collab peers get transport
  // through the document itself, so nothing relays it by hand any more.
  startClipLifecycle();
  startMediaEvents();
  startAutoplayAnchor();

  // Runtime override bus — graph-driven, parallel to track-clip overrides.
  // The persist hook is left unset until set_*_param nodes land in Phase 1.5;
  // until then, `persist: true` falls through to a log + no-op.
  // See dev-notes/modules/runtime-overrides.md.
  // Overrides fan out as retained mesh documents — one write reaches local
  // tabs, collab peers and object-share subscribers, so there is no forwarder
  // to install and no /ws broadcast to make.
  runtimeOverrideManager.init(null);

  // Data-channel bus — generic graph→frontend publish surface (set_data node →
  // feed/template compose layer). Sibling of the override bus, and like it
  // needs no wiring: each published field is a retained mesh document, so one
  // write reaches local tabs, collab peers and object-share subscribers.
  // See dev-notes/modules/data-channels.md.

  // Spawn manager — ephemeral clip-clone spawning. Subscribes to playback
  // completion events so it can tear down tmp entities on clip end.
  // See dev-notes/modules/spawn.md.
  spawnManager.init(wsSync);

  // Standalone project graphs — start every persisted-enabled graph on boot.
  // See dev-notes/modules/project-graphs.md.
  // Plugins before anything that resolves node kinds, Action kinds or
  // composite types: their contributions must be registered when graphs are
  // built and action graphs are regenerated. A failing plugin never blocks
  // boot. See dev-notes/modules/plugins.md.
  {
    const { getPluginHost } = await import('./plugins/loader.js');
    const { readConfig } = await import('./routes/config.js');
    const { applyPendingChanges, PluginManager, setPluginManager } =
      await import('./plugins/manager.js');
    const { publishCatalog, setPluginCommandHandler } =
      await import('./mesh/pluginCatalog.js');
    // What the Plugins window scheduled for this start (disable / uninstall /
    // update) happens before anything loads.
    applyPendingChanges();
    const cfg = await readConfig();
    await getPluginHost().loadAll({
      dev: cfg.plugins?.dev,
      settings: cfg.plugins?.settings,
    });
    // Tabs learn about plugins from `plugin` mesh documents (principle 7).
    const { publishPlugins } = await import('./mesh/plugins.js');
    publishPlugins(getPluginHost().list());
    const manager = new PluginManager({
      publish: publishCatalog,
      publishPlugins: () => publishPlugins(getPluginHost().list()),
      hostVersion: getPluginHost().version,
    });
    setPluginManager(manager);
    setPluginCommandHandler((cmd) => manager.handle(cmd));
    manager.publish();
    // Registries are an outside service: never block boot on them.
    void manager.refresh();
  }

  const { logicManager } = await import('./logic/manager.js');
  // Actions first: create missing action graphs and regenerate unmodified
  // ones whose template changed, so the graphs started below are current.
  // See dev-notes/modules/actions.md.
  const { actionLifecycle } = await import('./actions/lifecycle.js');
  actionLifecycle.bootSync();
  logicManager.startAllEnabled();
  // A project switched on or off: its graphs, chat and OBS connections and
  // autoplay clips follow (behavior managers and plugins are handled in
  // projects/activation.ts itself).
  const { onProjectActivation } = await import('./projects/activation.js');
  onProjectActivation((projectId) => logicManager.reconcileProject(projectId));
  const { reconcileProjectClips } = await import('./track_clips/lifecycle.js');
  onProjectActivation((projectId, active) =>
    reconcileProjectClips(projectId, active)
  );
  const { evaluateAutoplay } = await import('./media_control/autoplay.js');
  onProjectActivation(() => evaluateAutoplay());

  // Overlive integration — one shared kit per project with configured accounts.
  // See dev-notes/modules/overlive.md.
  const { initOverliveManager } = await import('./overlive/manager.js');
  const overliveManager = initOverliveManager(wsSync);
  await overliveManager.startAll();
  onProjectActivation((projectId) => overliveManager.refreshProject(projectId));

  // Render-client lifecycle — client_hello / disconnect → client_lifecycle
  // nodes. vspark-native: works for a plain browser tab, no OBS needed.
  // See dev-notes/modules/obs.md.
  const { initObsManager } = await import('./obs/manager.js');
  const obsManager = initObsManager();
  wsSync.onClientConnected((ws) => {
    ws.on('close', () => obsManager.handleClientGone(ws));
  });

  // OBS integration — one backend-held obs-websocket connection per project
  // (credentials in the Accounts UI). Carries every OBS control and state node:
  // scene/transition/output control, audio volume/mute, replay path.
  // See dev-notes/modules/obs.md.
  const { initObsWsManager } = await import('./obs/ws_manager.js');
  const obsWsManager = initObsWsManager(wsSync);
  obsWsManager.startAll();
  onOutputWindowOpened = (projectId, title) =>
    obsWsManager.windowOpened(projectId, title);
  // A renamed compose scene: point OBS's captures, sources and scene at the
  // new name (obs/sceneRename.ts).
  {
    const composeLayers = getMeshCollection('compose_layer');
    if (composeLayers) {
      const { composeSceneRenameWatcher } =
        await import('./obs/sceneRename.js');
      const check = composeSceneRenameWatcher((r) =>
        obsWsManager.composeSceneRenamed(r)
      );
      let pending: ReturnType<typeof setTimeout> | null = null;
      composeLayers.observe('**', () => {
        if (pending) return;
        pending = setTimeout(() => {
          pending = null;
          check(composeLayers.all() as never);
        }, 250);
      });
      check(composeLayers.all() as never);
    }
  }
  onProjectActivation((projectId) => obsWsManager.refreshProject(projectId));
  // "Add to OBS" in the compose scene settings: obs_command requests from tabs.
  {
    const { setObsCommandHandler } = await import('./mesh/obsCommands.js');
    const { handleObsCommand } = await import('./obs/add_compose_scene.js');
    setObsCommandHandler((cmd) =>
      handleObsCommand(cmd, {
        clientFor: (projectId) => obsWsManager.clientFor(projectId),
        composeLayer: (id) =>
          getMeshCollection('compose_layer')?.get(id) as
            | Record<string, unknown>
            | undefined,
        viewerOrigin: resolveViewerOrigin(),
      })
    );
  }

  // System-wide hotkeys — installs a global keyboard hook (lazily, only while a
  // `system_hotkey` node exists in some running graph) and fires matching key
  // presses into those nodes. Best-effort: degrades gracefully where the OS
  // hook is unavailable. See dev-notes/modules/hotkeys.md.
  const { hotkeyManager } = await import('./hotkeys/manager.js');
  stopHotkeys = () => hotkeyManager.close();
  const { setHotkeyCommandHandler } = await import('./mesh/hotkeyCommands.js');
  setHotkeyCommandHandler(async (action) => {
    if (action !== 'retry') return { ok: false, error: 'unknown_action' };
    await hotkeyManager.retry();
    return { ok: true, state: hotkeyManager.status.state };
  });
  logicManager.onGraphsChanged(() => void hotkeyManager.sync());
  void hotkeyManager.sync();

  // Client-mesh signaling relay: track each client's participant id + tear it
  // down on disconnect so the roster stays accurate.
  clientMeshRelay.initWs(wsSync);
  wsSync.onClientConnected((ws) => {
    ws.on('close', () => clientMeshRelay.onWsClose(ws));
  });

  // Rebroadcast current state to any newly-connecting client. Runtime overrides
  // and data channels no longer need a line here: they are retained mesh
  // documents, so a tab's subscription snapshot carries the current values
  // (mesh/runtime.ts).
  wsSync.onClientConnected((ws) => {
    // Unified sync layer snapshot (no-op until field/stream resources land).
    sync.sendSnapshotTo((env) =>
      wsSync.sendTo(
        ws,
        SYNC_MESSAGE_KIND,
        env as unknown as Record<string, unknown>
      )
    );
    // Replay share offers so a tab that opens after a grant still sees them.
    multiplayerManager.sendSharingSnapshotTo((kind, payload) =>
      wsSync.sendTo(ws, kind, payload)
    );
  });

  // Handle browser → server media messages
  wsSync.onMessage((kind, payload, sourceWs) => {
    if (assistantManager.handle(kind, payload, sourceWs)) {
      return;
    }
    if (kind === 'lipsync_input') {
      const msg = payload as LipsyncInputMessage;
      lipsyncManager.fireVisemes(msg.behaviorId, msg.visemes ?? {});
    } else if (kind === 'tracking_input') {
      const msg = payload as TrackingInputMessage;
      trackingManager.fireLandmarks(msg.behaviorId, {
        face: msg.face,
        leftHand: msg.leftHand,
        rightHand: msg.rightHand,
        pose: msg.pose,
        faceBlendshapes: msg.faceBlendshapes,
      });
    } else if (kind === 'avatar_expressions_report') {
      const msg = payload as AvatarExpressionsReportMessage;
      apiControllerManager.setExpressionsForNode(
        msg.nodeId,
        msg.expressions ?? []
      );
    } else if (kind === 'client_hello') {
      // Render client announcing its identity (projectId + stable target marker).
      const msg = payload as ClientHelloMessage;
      if (typeof msg.projectId === 'string')
        obsManager.handleHello(sourceWs, msg.projectId, msg.target ?? '');
    } else if (kind === 'mp_share_write') {
      // Phase 6 relay: a browser client with no direct edge asks us to forward a
      // write to the owning peer over the mesh. The owner authorizes + persists.
      const p = payload as { owner?: string; env?: SyncEnvelope };
      if (typeof p.owner === 'string' && p.env)
        multiplayerManager.relayWrite(p.owner, p.env);
    } else if (kind === 'mesh_hello') {
      // A browser client registers its participant id for the client mesh.
      const p = payload as { participantId?: string };
      if (typeof p.participantId === 'string')
        clientMeshRelay.onHello(sourceWs, p.participantId);
    } else if (kind === 'mesh_signal') {
      // SDP/ICE from a client toward another mesh participant.
      const p = payload as { to?: string; data?: unknown };
      if (typeof p.to === 'string')
        clientMeshRelay.onSignal(sourceWs, p.to, p.data);
    }
  });

  function mapRow(r: Record<string, unknown>) {
    return {
      id: r.id as string,
      nodeId: r.node_id as string,
      kind: r.kind as string,
      enabled: (r.enabled as number) === 1,
      config: JSON.parse((r.config as string) || '{}'),
    };
  }

  // Behaviors' stored graphs first: create missing ones and regenerate
  // unmodified ones whose template changed, so the managers below start from
  // current graphs. See dev-notes/modules/component-managers.md.
  const { behaviorGraphLifecycle } =
    await import('./behaviors/graphLifecycle.js');
  behaviorGraphLifecycle.bootSync();

  // Start receivers for any components that were persisted
  const vmcRows = getDb()
    .prepare(
      "SELECT * FROM behaviors WHERE kind IN ('vmc_receiver', 'vmc_receiver_2d', 'learned_tracker')"
    )
    .all() as Record<string, unknown>[];
  vmcManager.syncBehaviors(vmcRows.map(mapRow));

  const ifacialMocapRows = getDb()
    .prepare("SELECT * FROM behaviors WHERE kind = 'ifacialmocap_receiver'")
    .all() as Record<string, unknown>[];
  ifacialMocapManager.syncBehaviors(ifacialMocapRows.map(mapRow));

  const breathingRows = getDb()
    .prepare("SELECT * FROM behaviors WHERE kind = 'breathing'")
    .all() as Record<string, unknown>[];
  breathingManager.syncBehaviors(breathingRows.map(mapRow));

  const manualCalibrationRows = getDb()
    .prepare("SELECT * FROM behaviors WHERE kind = 'manual_calibration'")
    .all() as Record<string, unknown>[];
  manualCalibrationManager.syncBehaviors(manualCalibrationRows.map(mapRow));

  const poseStylizerRows = getDb()
    .prepare("SELECT * FROM behaviors WHERE kind = 'pose_stylizer'")
    .all() as Record<string, unknown>[];
  poseStylizerManager.syncBehaviors(poseStylizerRows.map(mapRow));

  const blendshapeLimiterRows = getDb()
    .prepare("SELECT * FROM behaviors WHERE kind = 'blendshape_limiter'")
    .all() as Record<string, unknown>[];
  blendshapeLimiterManager.syncBehaviors(blendshapeLimiterRows.map(mapRow));

  const emotionDetectionRows = getDb()
    .prepare("SELECT * FROM behaviors WHERE kind = 'emotion_detection'")
    .all() as Record<string, unknown>[];
  emotionDetectionManager.syncBehaviors(emotionDetectionRows.map(mapRow));

  const lipsyncRows = getDb()
    .prepare("SELECT * FROM behaviors WHERE kind = 'lipsync_processor'")
    .all() as Record<string, unknown>[];
  lipsyncManager.syncBehaviors(lipsyncRows.map(mapRow));

  const trackingRows = getDb()
    .prepare("SELECT * FROM behaviors WHERE kind = 'mediapipe_tracker'")
    .all() as Record<string, unknown>[];
  trackingManager.syncBehaviors(trackingRows.map(mapRow));

  const apiControllerRows = getDb()
    .prepare("SELECT * FROM behaviors WHERE kind = 'api_controller'")
    .all() as Record<string, unknown>[];
  apiControllerManager.syncBehaviors(apiControllerRows.map(mapRow));

  // PORT override lets two instances run on one box (multiplayer testing).
  const port = PORT;
  server.listen(port, async () => {
    console.log(`vspark listening on http://localhost:${port}`);
    // Browsers on other machines enroll with this code (auth/clients.ts).
    console.log(`Pairing code for other devices: ${currentPairingCode()}`);
    onPairingCode((code) => console.log(`New pairing code: ${code}`));
    // Loopback is always allowed and trusted; these are the additions.
    const { allowed, trusted } = networkSettings();
    console.log(`Connections allowed from: localhost, ${allowed}`);
    console.log(`Browsers that join without a code: localhost, ${trusted}`);
    for (const { setting, entry } of unknownNetworkEntries())
      console.warn(`${setting}: ignoring unknown entry "${entry}"`);
    if (existsSync(PUBLIC_DIR)) {
      const { default: open } = await import('open');
      open(`http://localhost:${port}`);
    }
  });
}

// Clean shutdown releases the DB lock's PID file so the next start doesn't see
// a stale holder. Handlers are idempotent; process.exit re-raises the default.
let shuttingDown = false;
/** Unhooks the global keyboard hook (set once the hotkey manager is up). */
let stopHotkeys: (() => void) | null = null;
function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    stopHotkeys?.();
    outputWindows?.stop();
    closeDb();
  } finally {
    process.exit(signal === 'SIGINT' ? 130 : 143);
  }
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
// Also covers process.exit paths that bypass shutdown() (e.g. the update exit).
process.on('exit', () => outputWindows?.stop());

start();
