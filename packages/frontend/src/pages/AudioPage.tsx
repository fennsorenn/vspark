/**
 * The audio page, `/audio/:projectId`: a project's sound, nothing to see.
 *
 * Added to OBS as its own browser source (audio mode `web`) or played by a
 * transparent window of the output-window app (mode `app`, `?output=window`,
 * for OBS Application Audio Capture or a chosen output device). It publishes
 * its presence like a viewer and plays what the project's audio route gives
 * it (audio/output.ts): the project's sounds, and the media audio of the
 * compose scenes the route names — the ones on air.
 *
 * Media follow their shared playback state (mediaFollower.ts), like every
 * viewer, so the audio page plays the same moment the viewers show. A 3D
 * audio node plays here without its position (no camera to hear it from).
 */
import { useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { useMeshSelector } from '@fennsorenn/mesh-react';
import { useCollection } from '../mesh/useCollection';
import { audioRouteId, type AudioRouteDoc } from '@vspark/shared/audioOutput';
import { useAudioOutput, useElementSink } from '../audio/output';
import { useSoundCues } from '../mesh/soundCues';
import { useComposeLayers } from '../mesh/compose';
import { useWithSpawns } from '../mesh/spawns';
import { useSceneNodes } from '../mesh/nodes';
import { useProjectDoc } from '../mesh/projects';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useTranslation } from 'react-i18next';
import { useWsSync } from '../hooks/useWsSync';
import { useTrackClipEvaluator } from '../hooks/useTrackClipEvaluator';
import type { ComposeLayerRecord } from '../api/client';
import { useProjectStore } from '../store/projectStore';
import { useMediaStore } from '../store/mediaStore';
import { type StageObject } from '../store/editorTypes';
import { type AssetFile } from '../api/client';
import {
  useMediaFollower,
  useMediaPlayback,
} from '../components/editor/mediaFollower';
import { useAssetUrl, useAssets } from '../mesh/assets';

/** A video or audio entity the audio page plays. */
export interface AudioEntity {
  targetId: string;
  kind: 'video' | 'audio';
  src: string;
  loop: boolean;
  /** Muted unless a command unmutes it (the entity's own setting). */
  muted: boolean;
  volume: number;
}

const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);

/**
 * The media of compose scenes `sceneIds`: their video and audio layers, those
 * of the scenes they include, and the video and audio nodes of the 3D scenes
 * their camera views show. Each entity once.
 */
export function audioEntities(
  sceneIds: readonly string[],
  layers: readonly ComposeLayerRecord[],
  nodes: readonly StageObject[],
  assets: readonly AssetFile[]
): AudioEntity[] {
  const out = new Map<string, AudioEntity>();
  const seenScenes = new Set<string>();
  const seen3d = new Set<string>();
  const assetUrl = (id: string | null) =>
    (id && assets.find((a) => a.id === id)?.url) || null;

  const add3d = (rootId: string) => {
    if (seen3d.has(rootId)) return;
    seen3d.add(rootId);
    for (const n of nodes) {
      if (n.rootSceneNodeId !== rootId) continue;
      const c = (n.components ?? {}) as Record<string, Record<string, unknown>>;
      const v = c.video;
      const a = c.audio;
      if (v && typeof v.sourceUrl === 'string' && v.sourceUrl)
        out.set(n.id, {
          targetId: n.id,
          kind: 'video',
          src: v.sourceUrl,
          loop: v.loop !== false,
          muted: v.muted !== false,
          volume: num(v.volume, 1),
        });
      else if (a && typeof a.sourceUrl === 'string' && a.sourceUrl)
        out.set(n.id, {
          targetId: n.id,
          kind: 'audio',
          src: a.sourceUrl,
          loop: a.loop === true,
          muted: false,
          volume: num(a.volume, 1),
        });
    }
  };

  const addScene = (sceneId: string) => {
    if (seenScenes.has(sceneId)) return;
    seenScenes.add(sceneId);
    for (const l of layers) {
      if (l.rootComposeSceneId !== sceneId) continue;
      const cfg = l.config ?? {};
      if (l.kind === 'video' || l.kind === 'audio') {
        const src = assetUrl(l.assetId);
        if (!src) continue;
        const video = l.kind === 'video';
        out.set(l.id, {
          targetId: l.id,
          kind: l.kind,
          src,
          loop: video ? cfg.loop !== false : cfg.loop === true,
          muted: video ? cfg.muted !== false : cfg.muted === true,
          volume: num(cfg.volume, 1),
        });
      } else if (
        l.kind === 'scene_include' &&
        typeof cfg.includeSceneId === 'string'
      )
        addScene(cfg.includeSceneId);
      else if (l.kind === 'camera_view' && l.cameraNodeId) {
        const cam = nodes.find((n) => n.id === l.cameraNodeId);
        if (cam?.rootSceneNodeId) add3d(cam.rootSceneNodeId);
      }
    }
  };

  for (const id of sceneIds) addScene(id);
  return [...out.values()];
}

/** One entity, as a hidden element following its shared playback state. */
function EntityPlayer({ entity }: { entity: AudioEntity }) {
  const ref = useRef<HTMLMediaElement | null>(null);
  const playback = useMediaPlayback(entity.targetId);
  const swapUrl = useAssetUrl(
    entity.kind === 'video' ? playback?.sourceAssetId : null
  );
  const src = swapUrl ?? entity.src;
  useMediaFollower(ref, playback, entity.loop && !swapUrl, src);
  useElementSink(ref, src);
  const muted = playback?.muted ?? entity.muted;
  const volume = playback?.volume ?? entity.volume;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = muted;
    el.volume = Math.max(0, Math.min(1, volume));
  }, [muted, volume, src]);
  const props = {
    src,
    loop: entity.loop && !swapUrl,
    crossOrigin: 'anonymous' as const,
    style: { display: 'none' },
  };
  return entity.kind === 'video' ? (
    <video ref={(el) => void (ref.current = el)} muted playsInline {...props} />
  ) : (
    <audio ref={(el) => void (ref.current = el)} {...props} />
  );
}

export function AudioPage() {
  useWsSync();
  useTrackClipEvaluator();
  const { projectId } = useParams<{ projectId: string }>();
  useAudioOutput(projectId, 'audio', null);
  const { media, cues } = useMediaStore((s) => s.outputAudio);
  useSoundCues(projectId, cues);
  const { t } = useTranslation('common');
  const projectName = useProjectDoc(projectId)?.name;
  useDocumentTitle(t('titles.audio'), projectName);

  useEffect(() => {
    // Nothing to see: transparent in OBS and in the output window.
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    if (!projectId) return;
    useProjectStore.getState().setProject(projectId, '');
  }, [projectId]);

  const routeId = audioRouteId(projectId ?? '');
  const route = useMeshSelector(
    useCollection<AudioRouteDoc>('audio_route'),
    routeId,
    (c) => c.get(routeId)
  );
  // Spawned copies play their media too (mesh/spawns.ts).
  const layers = useWithSpawns('compose_layer', useComposeLayers());
  const nodes = useWithSpawns('scene_node', useSceneNodes());
  const assets = useAssets();
  const entities =
    media && route ? audioEntities(route.scenes, layers, nodes, assets) : [];
  return (
    <div className="vs-audio-page">
      {entities.map((e) => (
        <EntityPlayer key={e.targetId} entity={e} />
      ))}
    </div>
  );
}
