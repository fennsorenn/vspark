import { isDeleteKey } from '../../lib/keys';
import { useState, useRef, useEffect, useMemo, useId } from 'react';
import { describeError, notifyError } from '../../lib/notify';
import { pushToast } from '../../store/toastStore';
import { commitBehaviorCreate } from '../../mesh/behaviorWrites';
import { useTranslation } from 'react-i18next';
import { commitEffectCreate } from '../../mesh/effectWrites';
import { useEditorStore } from '../../store/editorStore';
import { api } from '../../api/client';
import {
  commitNodeCreate,
  commitNodePatch,
  commitNodePath,
} from '../../mesh/writes';
import { commitLayerCreate, commitLayerPath } from '../../mesh/layerWrites';
import type {
  AssetFile,
  BundleFileInput,
  Live2dBundleReport,
} from '../../api/client';
import type { BottomDockTab, Behavior } from '../../store/editorStore';
import { newBehaviorId, CAMERA_EFFECT_KINDS } from '../../store/editorStore';
import {
  BEHAVIOR_ICON,
  BEHAVIOR_FALLBACK,
  CAMERA_EFFECT_ICON,
  CAMERA_EFFECT_FALLBACK,
} from '../icons';
import { TrackClipTimeline } from './TrackClipTimeline';
import { PresetLibrary } from './PresetLibrary';
import { LooksLibrary } from '../looks/LooksLibrary';
import { CreatePalette } from './CreatePalette';
import { AssetThumb } from './AssetThumb';
import { DND_ASSET, DND_ASSETS, assetDrag } from './dnd';
import { ThemeSections } from './ThemeSections';
import {
  assetOwners,
  copyAssets,
  deleteAssets,
  moveAssets,
  sectionsOf,
} from '../../mesh/themeAssets';
import { useListSelection } from '../../hooks/useListSelection';
import { useConfirm } from '../DialogProvider';
import type { ContextMenuItem } from './ContextMenu';
import { useLooks, useThemes } from '../../mesh/looks';
import {
  applyFrameImage,
  behaviorCompatibleWith,
  createNodeFromLive2dAsset,
  nodeKindI18nKey,
} from './createKinds';
import { HelpButton } from '../../help/HelpButton';
import { useHelpStore } from '../../help/helpStore';
import { MenuButton } from '../MenuButton';
import { dockTabGroups, FILE_TABS, shownDockTab } from '../../store/dockTabs';
import { Live2dBundleReportWindow } from './Live2dBundleReportWindow';
import { Live2dManifestPicker } from './Live2dManifestPicker';
import {
  readDroppedFiles,
  expandZip,
  isZipFile,
  findManifests,
  stripCommonPrefix,
  selectBundle,
  planRelocations,
  ZipError,
} from '../../lib/live2dBundle';
import type { Relocation, AmbiguousRelocation } from '../../lib/live2dBundle';
import { useCameraEffects, useNodeBehaviors } from '../../mesh/hooks';
import { useComposeLayers } from '../../mesh/compose';
import { useSceneNodes } from '../../mesh/nodes';
import { useAssets } from '../../mesh/assets';

/** Everything the Upload button's picker offers: every file kind the backend
 *  stores (by extension), plus zips, which are checked for a Live2D model. */
const UPLOAD_ACCEPT = [
  '.vrm,.glb,.gltf',
  '.fbx,.bvh',
  '.jpg,.jpeg,.png,.webp,.gif,.avif,.svg',
  '.mp4,.webm,.mov,.m4v,.ogv',
  '.mp3,.wav,.ogg,.m4a,.aac,.flac',
  '.zip',
].join(',');

/** Per-tab contextual help target — one consistent `?` follows the active tab. */
const tabHelp: Partial<
  Record<BottomDockTab, { topic: string; anchor?: string; tipKey: string }>
> = {
  create: { topic: 'scene', anchor: 'nodes', tipKey: 'help.create' },
  models: { topic: 'avatar', anchor: 'loading', tipKey: 'help.models' },
  animations: {
    topic: 'avatar',
    anchor: 'animation',
    tipKey: 'help.animations',
  },
  images: { topic: 'assets', anchor: 'tabs', tipKey: 'help.tabs' },
  videos: { topic: 'assets', anchor: 'tabs', tipKey: 'help.tabs' },
  audio: { topic: 'assets', anchor: 'tabs', tipKey: 'help.tabs' },
  components: { topic: 'behaviors', anchor: 'vmc', tipKey: 'help.behaviors' },
  effects: { topic: 'camera-effects', anchor: 'what', tipKey: 'help.effects' },
  clips: { topic: 'track-clips', anchor: 'what', tipKey: 'help.clips' },
  presets: { topic: 'presets', anchor: 'what', tipKey: 'help.presets' },
  looks: { topic: 'looks', anchor: 'dock', tipKey: 'help.looks' },
};

export function AssetManager() {
  const { t } = useTranslation('assets');
  const openHelp = useHelpStore((s) => s.openHelp);
  const { activeSceneId, projectId, selectedNodeId, behaviorKinds } =
    useEditorStore();
  const assets = useAssets();
  // Theme assets: which theme owns which file, and the theme open in the
  // look editor (its section shows even when empty, as a drop target).
  const themes = useThemes();
  const looks = useLooks();
  const lookEditing = useEditorStore((s) => s.lookEditing);
  const editedThemeId =
    lookEditing?.kind === 'theme'
      ? lookEditing.id
      : lookEditing?.kind === 'look'
        ? (looks.find((l) => l.id === lookEditing.id)?.themeId ?? null)
        : null;
  const owners = useMemo(() => assetOwners(themes), [themes]);
  const nodes = useSceneNodes();
  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedEffects = useCameraEffects(selectedNode?.id);
  const selectedBehaviors = useNodeBehaviors(selectedNode?.id);
  const canApplyAnim =
    selectedNode?.kind === 'avatar' || selectedNode?.kind === 'model';
  const canApplyModel =
    selectedNode?.kind === 'avatar' || selectedNode?.kind === 'model';
  const canApplyTexture =
    selectedNode?.kind === 'billboard' || selectedNode?.kind === 'particle';
  const canApplyCameraBg = selectedNode?.kind === 'camera';
  const canApplyVideo = selectedNode?.kind === 'video';
  const canApplyAudio = selectedNode?.kind === 'audio';
  const canApplyLive2d = selectedNode?.kind === 'live2d';
  const setTab = useEditorStore((s) => s.setBottomTab);
  const leftTab = useEditorStore((s) => s.leftTab);
  // The "Add" action follows the left-dock context: Compose tab → create a
  // compose layer; Scene/Graphs tab → create a 3D scene node. Compose also
  // gets its own tab set (no 3D-only tabs, Create called "Layers").
  const composeMode = leftTab === 'compose';
  // The tab shown: on Compose a remembered 3D-only tab shows as Layers, while
  // the store keeps it for when you go back to Stage.
  const tab = shownDockTab(
    useEditorStore((s) => s.bottomTab),
    composeMode
  );
  const activeComposeSceneId = useEditorStore((s) => s.activeComposeSceneId);
  const selectComposeLayer = useEditorStore((s) => s.selectComposeLayer);
  const selectedComposeLayerId = useEditorStore(
    (s) => s.selectedComposeLayerId
  );
  const composeLayers = useComposeLayers();
  const selectedComposeLayer =
    composeLayers.find((l) => l.id === selectedComposeLayerId) ?? null;
  // A frame's 9-slice image comes from the image assets too.
  const canApplyImageLayer =
    selectedComposeLayer?.kind === 'image' ||
    selectedComposeLayer?.kind === 'frame';
  const canApplyVideoLayer = selectedComposeLayer?.kind === 'video';
  const canApplyAudioLayer = selectedComposeLayer?.kind === 'audio';
  const bottomDockHeight = useEditorStore((s) => s.bottomDockHeight);
  const bottomTabFlash = useEditorStore((s) => s.bottomTabFlash);
  const [uploading, setUploading] = useState(false);
  /** Which file of a multi-file upload is on its way (null for one file). */
  const [uploadCount, setUploadCount] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const uploadingLabel = uploadCount
    ? t('upload.uploadingCount', uploadCount)
    : t('upload.uploading');
  const [assetQuery, setAssetQuery] = useState('');

  // Tabs worth highlighting for the current selection. Non-destructive — every
  // tab stays clickable; relevant ones just get an accent so the eye lands on
  // them (e.g. select an avatar → Animations + Components light up).
  const relevantTabs = new Set<BottomDockTab>();
  if (selectedNode) {
    relevantTabs.add('components');
    if (selectedNode.kind === 'avatar' || selectedNode.kind === 'model') {
      relevantTabs.add('models');
      relevantTabs.add('animations');
    }
    if (selectedNode.kind === 'live2d') relevantTabs.add('models');
    if (selectedNode.kind === 'camera') {
      relevantTabs.add('effects');
      relevantTabs.add('images');
    }
    if (selectedNode.kind === 'billboard' || selectedNode.kind === 'particle')
      relevantTabs.add('images');
    if (selectedNode.kind === 'video') relevantTabs.add('videos');
    if (selectedNode.kind === 'audio') relevantTabs.add('audio');
  }
  // A selected compose media layer highlights its asset tab too.
  if (selectedComposeLayer) {
    if (
      selectedComposeLayer.kind === 'image' ||
      selectedComposeLayer.kind === 'frame'
    )
      relevantTabs.add('images');
    if (selectedComposeLayer.kind === 'video') relevantTabs.add('videos');
    if (selectedComposeLayer.kind === 'audio') relevantTabs.add('audio');
  }

  // Brief pulse of the active tab when something flashes it (scene "+" button,
  // Properties pickers). Toggling off→on restarts the CSS animation even when
  // the same tab is flashed twice in a row.
  const [flashing, setFlashing] = useState(false);
  useEffect(() => {
    if (!bottomTabFlash) return;
    setFlashing(false);
    const raf = requestAnimationFrame(() => setFlashing(true));
    const timer = setTimeout(() => setFlashing(false), 900);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [bottomTabFlash]);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const live2dInputRef = useRef<HTMLInputElement>(null);
  const live2dZipInputRef = useRef<HTMLInputElement>(null);
  // Open when a Live2D bundle's manifest referenced files the upload lacked.
  // `pending` holds the picked files for the retry; null when the bundle was
  // accepted and the report is only a warning.
  const [live2dReport, setLive2dReport] = useState<{
    report: Live2dBundleReport;
    rootName: string;
    pending: BundleFileInput[] | null;
    relocations: Relocation[];
    ambiguousRelocations: AmbiguousRelocation[];
  } | null>(null);
  // Open when a folder/archive held several models and one must be chosen.
  const [live2dPicker, setLive2dPicker] = useState<{
    files: BundleFileInput[];
    rootName: string;
    manifests: string[];
  } | null>(null);

  // A Live2D model is a folder (manifest + moc3 + textures), not a single file;
  // `webkitdirectory` isn't in React's input attribute types, so set it directly.
  // The upload inputs are always mounted (the Upload button is on every tab),
  // so this runs once with the ref set.
  useEffect(() => {
    const el = live2dInputRef.current;
    if (!el) return;
    el.setAttribute('webkitdirectory', '');
    el.setAttribute('directory', '');
  }, []);

  // The Models tab holds both 3D models (vrm/glb) and Live2D bundles.
  const models = assets.filter(
    (a) => a.kind === 'model' || a.kind === 'live2d'
  );
  const animations = assets.filter((a) => a.kind === 'animation');
  const images = assets.filter((a) => a.kind === 'image');
  const videos = assets.filter((a) => a.kind === 'video');
  const audioAssets = assets.filter((a) => a.kind === 'audio');

  // The file tabs' cards, as shown: the tab's files matching the search,
  // grouped by theme. `fileOrder` is their visual order (collapsed sections
  // left out) — the order Shift-click ranges and Ctrl+A follow.
  const tabFiles =
    tab === 'models'
      ? models
      : tab === 'animations'
        ? animations
        : tab === 'images'
          ? images
          : tab === 'videos'
            ? videos
            : tab === 'audio'
              ? audioAssets
              : [];
  const fileQuery = assetQuery.trim().toLowerCase();
  const fileList = fileQuery
    ? tabFiles.filter((a) => a.name.toLowerCase().includes(fileQuery))
    : tabFiles;
  const fileSections = sectionsOf(
    fileList,
    (a) => owners.get(a.id),
    themes,
    editedThemeId
  );
  const collapsed = useEditorStore((s) => s.collapsedSections);
  const fileOrderKey = (
    fileSections.some((s) => s.theme)
      ? fileSections.filter(
          (s) => !collapsed.includes(s.theme?.id ?? '__project')
        )
      : fileSections
  )
    .flatMap((s) => s.items.map((a) => a.id))
    .join('\n');
  const fileOrder = useMemo(
    () => (fileOrderKey ? fileOrderKey.split('\n') : []),
    [fileOrderKey]
  );
  const fileSel = useListSelection('asset', fileOrder);
  const pruneSelection = useEditorStore((s) => s.pruneSelection);
  // Only what is shown stays selected (another tab, a search, a collapsed
  // section or a deleted file drops out).
  useEffect(() => {
    const shown = new Set(fileOrder);
    pruneSelection('asset', (id) => shown.has(id));
  }, [fileOrder, pruneSelection]);
  const confirm = useConfirm();
  /** The files an action on `id` covers: the selection when `id` is in it. */
  const filesFor = (id: string) =>
    fileSel.isSelected(id) ? fileSel.ids : [id];
  const deleteFiles = async (ids: readonly string[]) => {
    const one = ids.length === 1 ? assets.find((a) => a.id === ids[0]) : null;
    const ok = await confirm({
      title: t('selection.confirmTitle'),
      message: one
        ? t('selection.confirmOne', { name: one.name })
        : t('selection.confirmMany', { count: ids.length }),
      confirmLabel: t('selection.confirmLabel'),
      danger: true,
    });
    if (!ok) return;
    deleteAssets(ids).catch((e: unknown) =>
      notifyError(t('alerts.deleteFailed'), e)
    );
  };

  // ── Live2D bundle ingestion ────────────────────────────────────────────────
  //
  // A Live2D model is a folder of files that only work together, and it reaches
  // us three ways: the folder picker, a folder dropped on the dock, or a zip
  // (expanded in the browser). All three converge on `uploadLive2dBundle` with
  // paths relative to the model root — those paths ARE the model, so everything
  // here exists to keep them intact.
  //
  // The backend resolves the manifest's FileReferences against the arriving
  // files. Missing moc3/textures reject the upload outright (nothing is stored)
  // and missing motions/expressions upload with a warning — either way the
  // report opens naming the files, instead of leaving the user to discover a
  // blank puppet later.

  /** Post a bundle, then route the outcome to the report window. */
  const uploadBundle = async (files: BundleFileInput[], rootName: string) => {
    if (!projectId) {
      notifyError(t('alerts.noProject'));
      return;
    }
    setUploading(true);
    try {
      const { asset, missingOptional } = await api.uploadLive2dBundle(
        projectId,
        rootName,
        files
      );
      setTab('models');
      setLive2dReport(
        missingOptional.length === 0
          ? null
          : {
              rootName,
              // Already stored and rendering — nothing to supply, so no
              // pending set and no retry.
              pending: null,
              relocations: [],
              ambiguousRelocations: [],
              report: {
                manifest: asset.name,
                refs: missingOptional,
                missingRequired: [],
                missingOptional,
                errors: [],
              },
            }
      );
    } catch (e: unknown) {
      const report = api.live2dBundleReport(e);
      // Hold the picked files so the completion window can top them up rather
      // than making the user re-select everything they already chose. Before
      // asking for anything, check whether the "missing" files are simply
      // sitting at the wrong path — a rearranged folder still has them all.
      if (report) {
        const { relocations, ambiguous } = planRelocations(
          files.map((f) => f.relPath),
          [...report.missingRequired, ...report.missingOptional].map(
            (r) => r.relPath
          ),
          report.refs.map((r) => r.relPath)
        );
        setLive2dReport({
          rootName,
          report,
          pending: files,
          relocations,
          ambiguousRelocations: ambiguous,
        });
      } else notifyError(t('alerts.live2dUploadFailed'), e);
    } finally {
      setUploading(false);
    }
  };

  /**
   * Take a candidate file set through prefix-stripping and model selection,
   * then upload. An archive usually wraps the model in one folder; several
   * manifests means the user has to say which model they meant.
   */
  const ingestLive2dBundle = async (
    raw: BundleFileInput[],
    fallbackName: string
  ) => {
    const { files, prefix } = stripCommonPrefix(raw);
    const rootName = prefix ?? fallbackName;
    const manifests = findManifests(files);
    if (manifests.length > 1) {
      setLive2dPicker({ files, rootName, manifests });
      return;
    }
    await uploadBundle(files, rootName);
  };

  const handleUploadLive2dFolder = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    await ingestLive2dBundle(
      list.map((f) => ({ relPath: f.webkitRelativePath || f.name, file: f })),
      'live2d-model'
    );
  };

  const handleUploadLive2dZip = async (file: File) => {
    setUploading(true);
    let expanded: BundleFileInput[];
    try {
      expanded = await expandZip(file);
    } catch (e) {
      setUploading(false);
      notifyError(
        t('alerts.live2dZipFailed'),
        e instanceof ZipError ? e : undefined
      );
      return;
    }
    setUploading(false);
    if (findManifests(expanded).length === 0) {
      notifyError(t('alerts.live2dZipNoManifest'));
      return;
    }
    await ingestLive2dBundle(expanded, file.name.replace(/\.zip$/i, ''));
  };

  // OS file drag-and-drop onto the dock. Uploads every dropped file, then jumps
  // to the tab for the first file's kind so the upload is visible.
  const KIND_TO_TAB: Record<string, BottomDockTab> = {
    model: 'models',
    animation: 'animations',
    image: 'images',
    video: 'videos',
    audio: 'audio',
  };
  const dragDepth = useRef(0);
  const [fileDragOver, setFileDragOver] = useState(false);

  const handleUploadFiles = async (files: FileList | File[]) => {
    if (!projectId) {
      notifyError(t('alerts.noProject'));
      return;
    }
    const list = Array.from(files);
    if (list.length === 0) return;
    setUploading(true);
    let firstKind: string | null = null;
    const failures: { name: string; err: unknown }[] = [];
    for (const [i, file] of list.entries()) {
      // Files go up one at a time; with several, say which one is on its way
      // so a large batch doesn't look hung.
      if (list.length > 1)
        setUploadCount({ current: i + 1, total: list.length });
      try {
        const asset = await api.uploadAsset(projectId, file);
        if (firstKind == null) firstKind = asset.kind;
      } catch (err) {
        failures.push({ name: file.name, err });
      }
    }
    setUploading(false);
    setUploadCount(null);
    if (firstKind && KIND_TO_TAB[firstKind]) setTab(KIND_TO_TAB[firstKind]);
    if (failures.length === 1)
      notifyError(
        t('alerts.uploadFailedOne', { file: failures[0].name }),
        failures[0].err
      );
    else if (failures.length > 1)
      // One toast for the batch, each file's own reason behind "Details".
      pushToast(
        'error',
        t('alerts.uploadFailedFiles', {
          files: failures.map((f) => f.name).join(', '),
        }),
        {
          detail: failures
            .map((f) => {
              const d = describeError(f.err);
              return `${f.name}: ${d.reason ?? d.detail ?? ''}`;
            })
            .join('\n'),
        }
      );
  };

  // Only react to OS file drags (dataTransfer carries "Files"); internal asset/
  // tile drags use custom MIME types and must pass straight through.
  const isFileDrag = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types).includes('Files');

  /** A single zip, dropped or picked: a Live2D model when it holds a
   *  manifest, otherwise stored as a plain file. */
  const handleLoneZip = async (zip: File) => {
    let expanded: BundleFileInput[] = [];
    try {
      expanded = await expandZip(zip);
    } catch {
      // Unreadable archive — fall through and store it as a plain file
      // rather than refusing an upload the user may have meant literally.
    }
    if (findManifests(expanded).length > 0) {
      await ingestLive2dBundle(expanded, zip.name.replace(/\.zip$/i, ''));
      return;
    }
    await handleUploadFiles([zip]);
  };

  /** Files picked through Upload… / Files…: the same routing as a drop, so a
   *  lone zip holding a Live2D model takes the bundle path (plan D75). */
  const handlePickedFiles = async (picked: FileList) => {
    const list = Array.from(picked);
    if (list.length === 1 && isZipFile(list[0])) {
      await handleLoneZip(list[0]);
      return;
    }
    await handleUploadFiles(list);
  };

  /**
   * Route a drop: a Live2D bundle (dropped folder or zip containing a manifest)
   * takes the bundle path; anything else keeps the existing per-file upload, so
   * dropping images/video/audio/VRMs works exactly as before.
   *
   * `e.dataTransfer` must be read synchronously — the event's data is cleared
   * once the handler yields, so the walk starts before any `await`.
   */
  const handleDrop = async (dataTransfer: DataTransfer) => {
    const { files, hadDirectory } = await readDroppedFiles(dataTransfer);
    if (files.length === 0) return;

    // A lone zip: expand it and see whether it is a model.
    if (files.length === 1 && isZipFile(files[0].file)) {
      await handleLoneZip(files[0].file);
      return;
    }

    // A dropped folder holding a manifest is a bundle; a folder of ordinary
    // media is just several files.
    if (hadDirectory && findManifests(files).length > 0) {
      await ingestLive2dBundle(files, 'live2d-model');
      return;
    }
    await handleUploadFiles(files.map((f) => f.file));
  };

  const handleAddToScene = async (asset: AssetFile) => {
    if (!activeSceneId) {
      notifyError(t('alerts.noScene'));
      return;
    }
    const ext = asset.name.split('.').pop()?.toLowerCase();
    const nodeKind = ext === 'vrm' ? 'avatar' : 'model';
    try {
      await commitNodeCreate(activeSceneId, {
        parentId: null,
        name: asset.name,
        kind: nodeKind,
        filePath: asset.url,
        components: {
          transform: {
            type: 'transform',
            x: 0,
            y: 0,
            z: 0,
            rx: 0,
            ry: 0,
            rz: 0,
            sx: 1,
            sy: 1,
            sz: 1,
          },
        },
      });
    } catch (e: unknown) {
      notifyError(t('alerts.addSceneFailed'), e);
    }
  };

  const handleAddAsBillboard = async (asset: AssetFile) => {
    if (!activeSceneId) {
      notifyError(t('alerts.noSceneShort'));
      return;
    }
    try {
      await commitNodeCreate(activeSceneId, {
        parentId: null,
        name: asset.name,
        kind: 'billboard',
        filePath: asset.url,
        components: {
          transform: {
            type: 'transform',
            x: 0,
            y: 0,
            z: 0,
            rx: 0,
            ry: 0,
            rz: 0,
            sx: 1,
            sy: 1,
            sz: 1,
          },
          billboard: {
            facing: 'world',
            backface: 'mirror',
            width: 1,
            height: 1,
            alpha: 1,
            textureUrl: asset.url,
          },
        },
      });
    } catch (e: unknown) {
      notifyError(t('alerts.addBillboardFailed'), e);
    }
  };

  const TRANSFORM_DEFAULT = {
    type: 'transform',
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    sx: 1,
    sy: 1,
    sz: 1,
  };

  const handleAddAsVideo = async (asset: AssetFile) => {
    if (!activeSceneId) {
      notifyError(t('alerts.noSceneShort'));
      return;
    }
    try {
      await commitNodeCreate(activeSceneId, {
        parentId: null,
        name: asset.name,
        kind: 'video',
        filePath: asset.url,
        components: {
          transform: TRANSFORM_DEFAULT,
          video: {
            type: 'video',
            assetId: asset.id,
            sourceUrl: asset.url,
            facing: 'world',
            backface: 'none',
            width: 1.6,
            height: 0.9,
            alpha: 1,
            autoplay: true,
            loop: true,
            onEnd: 'freeze',
            muted: true,
            volume: 1,
          },
        },
      });
    } catch (e: unknown) {
      notifyError(t('alerts.addVideoFailed'), e);
    }
  };

  const handleAddAsAudio = async (asset: AssetFile) => {
    if (!activeSceneId) {
      notifyError(t('alerts.noSceneShort'));
      return;
    }
    try {
      await commitNodeCreate(activeSceneId, {
        parentId: null,
        name: asset.name,
        kind: 'audio',
        filePath: asset.url,
        components: {
          transform: TRANSFORM_DEFAULT,
          audio: {
            type: 'audio',
            audioType: 'simple',
            assetId: asset.id,
            sourceUrl: asset.url,
            autoplay: true,
            loop: false,
            onEnd: 'stop',
            volume: 1,
            fadeTime: 0,
            refDistance: 1,
            rolloffFactor: 1,
            maxDistance: 100,
            coneInnerAngle: 360,
            coneOuterAngle: 360,
            coneOuterGain: 0,
          },
        },
      });
    } catch (e: unknown) {
      notifyError(t('alerts.addAudioFailed'), e);
    }
  };

  const handleAddAsLive2d = async (asset: AssetFile) => {
    if (!activeSceneId) {
      notifyError(t('alerts.noSceneShort'));
      return;
    }
    try {
      await createNodeFromLive2dAsset(asset, activeSceneId);
    } catch (e: unknown) {
      notifyError(t('alerts.addLive2dFailed'), e);
    }
  };

  const handleApplyLive2dModel = async (asset: AssetFile) => {
    if (!selectedNode) return;
    const existing = (selectedNode.components?.live2d ?? {}) as Record<
      string,
      unknown
    >;
    const components = {
      ...selectedNode.components,
      live2d: { type: 'live2d', ...existing, modelUrl: asset.url },
    };
    try {
      commitNodePatch(selectedNode.id, { components, filePath: asset.url });
    } catch (e: unknown) {
      notifyError(t('alerts.applyLive2dFailed'), e);
    }
  };

  // Add an image/video asset as a compose layer in the active compose scene.
  const handleAddAsLayer = async (
    asset: AssetFile,
    kind: 'image' | 'video'
  ) => {
    if (!activeComposeSceneId) {
      notifyError(t('alerts.noComposeScene'));
      return;
    }
    const config: Record<string, unknown> =
      kind === 'video'
        ? {
            objectFit: 'contain',
            autoplay: true,
            loop: true,
            onEnd: 'freeze',
            muted: true,
            volume: 1,
          }
        : { objectFit: 'contain' };
    try {
      const created = await commitLayerCreate(activeComposeSceneId, {
        name: asset.name,
        kind,
        assetId: asset.id,
        config,
      });
      selectComposeLayer(created.id);
    } catch (e: unknown) {
      notifyError(t('alerts.addLayerFailed'), e);
    }
  };

  const handleApplyMediaSource = async (
    asset: AssetFile,
    key: 'video' | 'audio'
  ) => {
    if (!selectedNode) return;
    const existing = (selectedNode.components?.[key] ?? {}) as Record<
      string,
      unknown
    >;
    const components = {
      ...selectedNode.components,
      [key]: { ...existing, assetId: asset.id, sourceUrl: asset.url },
    };
    try {
      commitNodePatch(selectedNode.id, { components, filePath: asset.url });
    } catch (e: unknown) {
      notifyError(t('alerts.applyMediaFailed'), e);
    }
  };

  // Compose media layers (image / video / audio) resolve their source from the
  // `assetId` column — set it on the selected layer from the drawer.
  const handleApplyMediaSourceToLayer = async (asset: AssetFile) => {
    const layer = selectedComposeLayer;
    if (!layer) return;
    try {
      if (layer.kind === 'frame') applyFrameImage(layer.id, asset.id);
      else commitLayerPath(layer.id, 'assetId', asset.id);
    } catch (e: unknown) {
      notifyError(t('alerts.applyMediaFailed'), e);
    }
  };

  const handleApplyTexture = async (asset: AssetFile) => {
    if (!selectedNode) return;
    const key = selectedNode.kind === 'particle' ? 'particle' : 'billboard';
    const existing = (selectedNode.components?.[key] ?? {}) as Record<
      string,
      unknown
    >;
    const components = {
      ...selectedNode.components,
      [key]: { ...existing, textureUrl: asset.url },
    };
    try {
      commitNodePath(selectedNode.id, 'components', components);
    } catch (e: unknown) {
      notifyError(t('alerts.applyTextureFailed'), e);
    }
  };

  const handleApplyCameraBg = async (asset: AssetFile) => {
    if (!selectedNode) return;
    const existing = (selectedNode.components?.camera ?? {}) as Record<
      string,
      unknown
    >;
    const components = {
      ...selectedNode.components,
      camera: { ...existing, backgroundImage: asset.url },
    };
    try {
      commitNodePath(selectedNode.id, 'components', components);
    } catch (e: unknown) {
      notifyError(t('alerts.applyCameraBgFailed'), e);
    }
  };

  const handleApplyModel = async (asset: AssetFile) => {
    if (!selectedNode) return;
    try {
      commitNodePath(selectedNode.id, 'filePath', asset.url);
    } catch (e: unknown) {
      notifyError(t('alerts.applyModelFailed'), e);
    }
  };

  const handleApplyAnimation = async (asset: AssetFile) => {
    if (!selectedNode) return;
    // Write the legacy idle shape AND clear any migrated
    // properties.animation.idle. The resolver (and the properties panel) prefer
    // the migrated { clipId } over the legacy idleUrl, so leaving a stale clipId
    // behind would silently pin the avatar to the *previous* idle — the new url
    // would land in the ignored legacy slot. Clearing it lets the Viewport
    // re-derive a fresh clip id for this url, exactly like the panel's edit path.
    const prevProps =
      (selectedNode.properties as Record<string, unknown>) ?? {};
    const prevAnim =
      (prevProps.animation as Record<string, unknown> | undefined) ?? {};
    const prevSpeed =
      (prevAnim.idle as { speed?: number } | undefined)?.speed ??
      (selectedNode.components?.animation as { speed?: number } | undefined)
        ?.speed ??
      1;
    const components = {
      ...selectedNode.components,
      animation: { idleUrl: asset.url, speed: prevSpeed },
    };
    const properties = {
      ...prevProps,
      animation: { ...prevAnim, idle: undefined },
    };
    try {
      commitNodePatch(selectedNode.id, { components, properties });
    } catch (e: unknown) {
      notifyError(t('alerts.applyAnimFailed'), e);
    }
  };

  // Set the clip as the avatar's *base* animation — the loop live tracking
  // stacks onto (properties.animation.base), distinct from the idle. Mirrors the
  // Properties panel's base-animation edit path (url shape, replaces base
  // wholesale so no stale clipId lingers).
  const handleApplyAnimationAsBase = async (asset: AssetFile) => {
    if (!selectedNode) return;
    const prevProps =
      (selectedNode.properties as Record<string, unknown>) ?? {};
    const prevAnim =
      (prevProps.animation as Record<string, unknown> | undefined) ?? {};
    const prevSpeed =
      (prevAnim.base as { speed?: number } | undefined)?.speed ?? 1;
    const properties = {
      ...prevProps,
      animation: { ...prevAnim, base: { url: asset.url, speed: prevSpeed } },
    };
    try {
      commitNodePath(selectedNode.id, 'properties', properties);
    } catch (e: unknown) {
      notifyError(t('alerts.applyAnimFailed'), e);
    }
  };

  const handleAddBehavior = async (kind: string) => {
    if (!selectedNode) return;
    const ct = behaviorKinds.find((c) => c.kind === kind);
    if (!ct) return;
    const comp: Behavior = {
      id: newBehaviorId(),
      nodeId: selectedNode.id,
      kind,
      enabled: true,
      config: { ...ct.defaultConfig },
    };
    await commitBehaviorCreate(selectedNode.id, comp);
  };

  const handleAddEffect = async (kind: string) => {
    if (!selectedNode || selectedNode.kind !== 'camera') return;
    const ek = CAMERA_EFFECT_KINDS.find((k) => k.kind === kind);
    if (!ek) return;
    const effect = {
      id: newBehaviorId(),
      nodeId: selectedNode.id,
      kind,
      enabled: true,
      config: { ...ek.defaultConfig },
    };
    await commitEffectCreate(selectedNode.id, effect);
  };

  // One clear active tab: filled, white text, a blue line underneath. Tabs
  // that fit the selection get a small dot instead of a second highlight.
  const tabBtn = (tabId: BottomDockTab): React.CSSProperties => {
    const active = tab === tabId;
    return {
      height: '100%',
      background: active ? '#1e2a3a' : 'none',
      border: 'none',
      boxShadow: active ? 'inset 0 -2px 0 #3b82f6' : 'none',
      color: active ? '#ffffff' : '#a8a8a8',
      padding: '0 12px',
      cursor: 'pointer',
      fontSize: 13,
      fontFamily: 'system-ui, sans-serif',
      display: 'inline-flex',
      alignItems: 'center',
      gap: 6,
      whiteSpace: 'nowrap',
      flexShrink: 0,
      animation: active && flashing ? 'vsTabFlash 0.45s ease 2' : undefined,
    };
  };
  const tabLabel = (tabId: BottomDockTab): string =>
    tabId === 'create' && composeMode ? t('tabs.layers') : t(`tabs.${tabId}`);
  const tabGroups = dockTabGroups(composeMode);
  // The dot's text, referenced by each fitting tab as its description (so the
  // tab's name stays just its label).
  const fitsId = useId();
  const isFileTab = FILE_TABS.has(tab);
  const help =
    tab === 'create' && composeMode
      ? { topic: 'compose', anchor: 'layers', tipKey: 'help.layers' }
      : tabHelp[tab];

  // Responsive tile grid for the card-based tabs (Components, Effects, assets).
  // Replaces the old one-card-per-row layout so a wide dock fills horizontally.
  const cardGrid: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
    gap: 8,
  };

  const sectionLabel: React.CSSProperties = {
    fontSize: 10,
    fontWeight: 700,
    color: '#666',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    margin: '12px 0 6px',
  };

  // One component card. `dimmed` is used for components that don't normally
  // apply to the selected node's kind — still addable, just de-emphasised.
  const renderBehaviorCard = (
    ct: (typeof behaviorKinds)[number],
    dimmed: boolean
  ) => {
    const alreadyAdded = selectedBehaviors.some((c) => c.kind === ct.kind);
    return (
      <div
        key={ct.kind}
        style={{
          background: '#1e1e1e',
          border: '1px solid #2a2a2a',
          borderRadius: 6,
          padding: '10px 12px',
          display: 'flex',
          gap: 10,
          alignItems: 'flex-start',
          opacity: dimmed ? 0.55 : 1,
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            lineHeight: 1,
            marginTop: 2,
            color: '#cfcfcf',
          }}
        >
          {(() => {
            const I = BEHAVIOR_ICON[ct.kind] ?? BEHAVIOR_FALLBACK;
            return <I size={20} />;
          })()}
        </span>
        <div style={{ flex: 1 }}>
          <div
            style={{
              fontSize: 13,
              fontWeight: 500,
              color: '#e0e0e0',
              marginBottom: 3,
            }}
          >
            {t(`kinds:behavior.${ct.kind}.label`, { defaultValue: ct.label })}
          </div>
          <div style={{ fontSize: 11, color: '#666', lineHeight: 1.4 }}>
            {t(`kinds:behavior.${ct.kind}.description`, {
              defaultValue: ct.description,
            })}
          </div>
        </div>
        <button
          style={{
            background: alreadyAdded ? '#1a2a1a' : '#1a3a1a',
            border: 'none',
            color: alreadyAdded ? '#4a7' : '#5b9',
            borderRadius: 4,
            padding: '3px 10px',
            cursor: alreadyAdded ? 'default' : 'pointer',
            fontSize: 11,
            flexShrink: 0,
            marginTop: 2,
          }}
          disabled={alreadyAdded}
          onClick={() => handleAddBehavior(ct.kind)}
          title={
            alreadyAdded
              ? t('card.alreadyAdded')
              : t('card.addToNode', { name: selectedNode!.name })
          }
        >
          {alreadyAdded ? t('card.added') : t('card.add')}
        </button>
      </div>
    );
  };

  const uploadBtn: React.CSSProperties = {
    background: uploading ? '#1a3a5a' : '#2563eb',
    border: 'none',
    color: '#fff',
    borderRadius: '5px 0 0 5px',
    height: 26,
    padding: '0 12px',
    cursor: uploading ? 'not-allowed' : 'pointer',
    fontSize: 12,
    fontWeight: 500,
    whiteSpace: 'nowrap',
  };
  /** A menu row: the entry's name with a grey hint under it. */
  const uploadItem = (label: string, hint: string) => (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span>{label}</span>
      <span style={{ fontSize: 11, color: '#9a9a9a', whiteSpace: 'normal' }}>
        {hint}
      </span>
    </span>
  );

  return (
    <div
      onDragEnter={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        dragDepth.current += 1;
        setFileDragOver(true);
      }}
      onDragOver={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (!isFileDrag(e)) return;
        dragDepth.current -= 1;
        if (dragDepth.current <= 0) {
          dragDepth.current = 0;
          setFileDragOver(false);
        }
      }}
      onDrop={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        dragDepth.current = 0;
        setFileDragOver(false);
        handleDrop(e.dataTransfer);
      }}
      style={{
        height: bottomDockHeight,
        flexShrink: 0,
        background: '#141414',
        borderTop: '1px solid #2a2a2a',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'system-ui, sans-serif',
        position: 'relative',
      }}
    >
      <BottomDockResizeHandle />
      {live2dReport && (
        <Live2dBundleReportWindow
          report={live2dReport.report}
          rootName={live2dReport.rootName}
          pending={live2dReport.pending}
          relocations={live2dReport.relocations}
          ambiguousRelocations={live2dReport.ambiguousRelocations}
          busy={uploading}
          onRetry={(files) => {
            const { rootName } = live2dReport;
            setLive2dReport(null);
            uploadBundle(files, rootName);
          }}
          onClose={() => setLive2dReport(null)}
        />
      )}
      {live2dPicker && (
        <Live2dManifestPicker
          manifests={live2dPicker.manifests}
          rootName={live2dPicker.rootName}
          onPick={(manifest) => {
            const { files, rootName } = live2dPicker;
            setLive2dPicker(null);
            uploadBundle(selectBundle(files, manifest), rootName);
          }}
          onClose={() => setLive2dPicker(null)}
        />
      )}
      {fileDragOver && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 50,
            background: 'rgba(37,99,235,0.12)',
            border: '2px dashed #2563eb',
            borderRadius: 6,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div style={{ color: '#cfe0ff', fontSize: 15, fontWeight: 600 }}>
            {t('upload.dropFiles')}
          </div>
        </div>
      )}
      <style>{`@keyframes vsTabFlash { 0%,100% { box-shadow: none } 50% { box-shadow: 0 0 0 2px #2563eb inset, 0 0 10px rgba(37,99,235,0.6) } }`}</style>
      <span id={fitsId} hidden>
        {t('tabs.fitsSelection')}
      </span>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          height: 40,
          borderBottom: '1px solid #2a2a2a',
          padding: '0 8px',
          gap: 8,
          flexShrink: 0,
        }}
      >
        {/* The tabs, in labelled groups. A narrow window scrolls this strip
            sideways; search, Upload and ? on the right keep their place. */}
        <div
          className="vs-dock-tabs"
          style={{
            flex: 1,
            minWidth: 0,
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            overflowX: 'auto',
            overflowY: 'hidden',
            scrollbarWidth: 'thin',
          }}
        >
          {tabGroups.map((g, gi) => (
            <div
              key={g.id}
              role="group"
              aria-label={g.labelKey ? t(g.labelKey) : undefined}
              style={{
                display: 'flex',
                alignItems: 'center',
                height: '100%',
                flexShrink: 0,
              }}
            >
              {gi > 0 && (
                <span
                  aria-hidden
                  style={{
                    width: 1,
                    height: 18,
                    background: '#2f2f2f',
                    margin: '0 8px',
                  }}
                />
              )}
              {g.labelKey && (
                <span
                  aria-hidden
                  style={{
                    fontSize: 10,
                    fontWeight: 600,
                    color: '#6a6a6a',
                    textTransform: 'uppercase',
                    letterSpacing: 0.5,
                    margin: '0 6px 0 2px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {t(g.labelKey)}
                </span>
              )}
              {g.tabs.map((tabId) => {
                const fits = relevantTabs.has(tabId);
                return (
                  <button
                    key={tabId}
                    className={`vs-tab-${tabId}`}
                    style={tabBtn(tabId)}
                    aria-pressed={tab === tabId}
                    aria-describedby={fits ? fitsId : undefined}
                    onClick={() => setTab(tabId)}
                  >
                    {tabLabel(tabId)}
                    {fits && (
                      <span
                        aria-hidden
                        title={t('tabs.fitsSelection')}
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: '50%',
                          background: '#facc15',
                          flexShrink: 0,
                        }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        {/* Always here, in this order: search, Upload, the active tab's ?.
            Search filters the file tabs and is disabled elsewhere (D76). */}
        <input
          className="vs-asset-search"
          value={isFileTab ? assetQuery : ''}
          disabled={!isFileTab}
          onChange={(e) => setAssetQuery(e.target.value)}
          placeholder={
            isFileTab
              ? t('search.placeholderTab', { tab: tabLabel(tab) })
              : t('search.placeholder')
          }
          aria-label={
            isFileTab
              ? t('search.placeholderTab', { tab: tabLabel(tab) })
              : t('search.placeholder')
          }
          title={isFileTab ? undefined : t('search.disabledHint')}
          style={{
            background: '#1a1a1a',
            border: '1px solid #2a2a2a',
            borderRadius: 5,
            color: '#ccc',
            height: 26,
            boxSizing: 'border-box',
            padding: '0 8px',
            fontSize: 12,
            width: 200,
            minWidth: 90,
            flexShrink: 1,
            opacity: isFileTab ? 1 : 0.5,
            cursor: isFileTab ? 'text' : 'not-allowed',
          }}
        />
        {/* One Upload split button on every tab (D75): the main part picks
            files of any supported type and works out where each goes; the ▾
            keeps the Live2D folder and zip routes. */}
        <span style={{ display: 'inline-flex', flexShrink: 0 }}>
          <button
            className="vs-upload"
            style={uploadBtn}
            disabled={uploading}
            title={t('upload.buttonTitle')}
            onClick={() => filesInputRef.current?.click()}
          >
            {uploading ? uploadingLabel : t('upload.button')}
          </button>
          <MenuButton
            className="vs-upload-menu"
            label={t('upload.moreOptions')}
            disabled={uploading}
            minWidth={300}
            style={{
              height: 26,
              minWidth: 0,
              padding: '0 7px',
              background: uploading ? '#1a3a5a' : '#2563eb',
              border: 'none',
              borderLeft: '1px solid #1e3a8a',
              borderRadius: '0 5px 5px 0',
              color: '#fff',
              fontSize: 11,
              cursor: uploading ? 'not-allowed' : 'pointer',
            }}
            items={[
              {
                kind: 'item',
                className: 'vs-upload-files',
                label: uploadItem(t('upload.files'), t('upload.filesHint')),
                onClick: () => filesInputRef.current?.click(),
              },
              {
                kind: 'item',
                className: 'vs-upload-live2d',
                label: uploadItem(t('upload.live2d'), t('upload.live2dTitle')),
                onClick: () => live2dInputRef.current?.click(),
              },
              {
                kind: 'item',
                className: 'vs-upload-live2d-zip',
                label: uploadItem(
                  t('upload.live2dZip'),
                  t('upload.live2dZipTitle')
                ),
                onClick: () => live2dZipInputRef.current?.click(),
              },
              { kind: 'divider' },
              {
                kind: 'item',
                className: 'vs-upload-help',
                label: uploadItem(t('upload.help'), t('upload.helpHint')),
                onClick: () => openHelp('assets', 'uploading'),
              },
            ]}
          >
            ▾
          </MenuButton>
          <input
            ref={filesInputRef}
            type="file"
            accept={UPLOAD_ACCEPT}
            style={{ display: 'none' }}
            multiple
            onChange={(e) => {
              if (e.target.files) handlePickedFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={live2dInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0)
                handleUploadLive2dFolder(e.target.files);
              e.target.value = '';
            }}
          />
          {/* A separate input from the folder picker above: a
              `webkitdirectory` input can only choose directories, so a zip
              needs an input of its own. */}
          <input
            ref={live2dZipInputRef}
            type="file"
            accept=".zip,application/zip"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleUploadLive2dZip(file);
              e.target.value = '';
            }}
          />
        </span>
        {/* One contextual help affordance for the active tab, always at the
            far right. */}
        <span
          style={{
            width: 16,
            display: 'inline-flex',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {help && (
            <HelpButton
              topic={help.topic}
              anchor={help.anchor}
              tip={t(help.tipKey)}
              size={12}
            />
          )}
        </span>
      </div>

      {tab === 'create' ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
          <CreatePalette />
        </div>
      ) : tab === 'clips' ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
          <TrackClipTimeline />
        </div>
      ) : tab === 'presets' ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
          <PresetLibrary />
        </div>
      ) : tab === 'looks' ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
          <LooksLibrary />
        </div>
      ) : (
        <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
          {/* Components tab */}
          {tab === 'components' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {!selectedNode && (
                <div
                  style={{
                    color: '#555',
                    fontSize: 12,
                    textAlign: 'center',
                    paddingTop: 12,
                  }}
                >
                  {t('empty.selectNode')}
                </div>
              )}
              {selectedNode &&
                (() => {
                  const compatible = behaviorKinds.filter((ct) =>
                    behaviorCompatibleWith(ct.applicableTo, selectedNode.kind)
                  );
                  const incompatible = behaviorKinds.filter(
                    (ct) =>
                      !behaviorCompatibleWith(
                        ct.applicableTo,
                        selectedNode.kind
                      )
                  );
                  return (
                    <>
                      <div style={cardGrid}>
                        {compatible.map((ct) => renderBehaviorCard(ct, false))}
                      </div>
                      {incompatible.length > 0 && (
                        <>
                          <div style={sectionLabel}>
                            {t('behaviors.otherBehaviors', {
                              kind: t(
                                `kinds:node.${nodeKindI18nKey(selectedNode)}`,
                                { defaultValue: selectedNode.kind }
                              ),
                            })}
                          </div>
                          <div style={cardGrid}>
                            {incompatible.map((ct) =>
                              renderBehaviorCard(ct, true)
                            )}
                          </div>
                        </>
                      )}
                    </>
                  );
                })()}
            </div>
          )}

          {/* Effects tab */}
          {tab === 'effects' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(!selectedNode || selectedNode.kind !== 'camera') && (
                <div
                  style={{
                    color: '#555',
                    fontSize: 12,
                    textAlign: 'center',
                    paddingTop: 12,
                  }}
                >
                  {t('empty.selectCamera')}
                </div>
              )}
              {selectedNode && selectedNode.kind === 'camera' && (
                <div style={cardGrid}>
                  {CAMERA_EFFECT_KINDS.map((ek) => {
                    const alreadyAdded = selectedEffects.some(
                      (e) => e.kind === ek.kind
                    );
                    return (
                      <div
                        key={ek.kind}
                        style={{
                          background: '#1e1e1e',
                          border: '1px solid #2a2a2a',
                          borderRadius: 6,
                          padding: '10px 12px',
                          display: 'flex',
                          gap: 10,
                          alignItems: 'flex-start',
                        }}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            lineHeight: 1,
                            marginTop: 2,
                            color: '#cfcfcf',
                          }}
                        >
                          {(() => {
                            const I =
                              CAMERA_EFFECT_ICON[ek.kind] ??
                              CAMERA_EFFECT_FALLBACK;
                            return <I size={20} />;
                          })()}
                        </span>
                        <div style={{ flex: 1 }}>
                          <div
                            style={{
                              fontSize: 13,
                              fontWeight: 500,
                              color: '#e0e0e0',
                              marginBottom: 3,
                            }}
                          >
                            {t(`kinds:effect.${ek.kind}.label`, {
                              defaultValue: ek.label,
                            })}
                          </div>
                          <div
                            style={{
                              fontSize: 11,
                              color: '#666',
                              lineHeight: 1.4,
                            }}
                          >
                            {t(`kinds:effect.${ek.kind}.description`, {
                              defaultValue: ek.description,
                            })}
                          </div>
                        </div>
                        <button
                          style={{
                            background: alreadyAdded ? '#1a2a1a' : '#1a3a1a',
                            border: 'none',
                            color: alreadyAdded ? '#4a7' : '#5b9',
                            borderRadius: 4,
                            padding: '3px 10px',
                            cursor: alreadyAdded ? 'default' : 'pointer',
                            fontSize: 11,
                            flexShrink: 0,
                            marginTop: 2,
                          }}
                          disabled={alreadyAdded}
                          onClick={() => handleAddEffect(ek.kind)}
                          title={
                            alreadyAdded
                              ? t('card.alreadyAdded')
                              : t('card.addToNode', { name: selectedNode.name })
                          }
                        >
                          {alreadyAdded ? t('card.added') : t('card.add')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Models / Animations / Images / Videos / Audio tabs */}
          {(tab === 'models' ||
            tab === 'animations' ||
            tab === 'images' ||
            tab === 'videos' ||
            tab === 'audio') &&
            (() => {
              const all = tabFiles;
              const list = fileList;
              if (all.length === 0)
                return (
                  <div
                    style={{
                      color: '#555',
                      fontSize: 12,
                      textAlign: 'center',
                      paddingTop: 20,
                    }}
                  >
                    {t('empty.noAssets', { tab: t(`tabs.${tab}`) })}
                  </div>
                );
              if (list.length === 0)
                return (
                  <div
                    style={{
                      color: '#555',
                      fontSize: 12,
                      textAlign: 'center',
                      paddingTop: 20,
                    }}
                  >
                    {t('empty.noMatch', {
                      tab: t(`tabs.${tab}`),
                      query: assetQuery,
                    })}
                  </div>
                );
              const cardStyle: React.CSSProperties = {
                background: '#1e1e1e',
                border: '1px solid #2a2a2a',
                borderRadius: 6,
                padding: '8px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                minWidth: 0,
              };
              const extBadge: React.CSSProperties = {
                display: 'inline-block',
                background: '#2a2a2a',
                borderRadius: 3,
                padding: '1px 6px',
                fontSize: 10,
                color: '#888',
                alignSelf: 'flex-start',
              };
              const renderCard = (asset: AssetFile) => (
                <div
                  key={asset.id}
                  className={
                    fileSel.isSelected(asset.id)
                      ? 'vs-asset-card vs-asset-card-selected'
                      : 'vs-asset-card'
                  }
                  aria-selected={fileSel.isSelected(asset.id)}
                  data-attach-kind="asset"
                  data-attach-id={asset.id}
                  data-attach-name={asset.name}
                  data-attach-url={asset.url}
                  style={{
                    ...cardStyle,
                    cursor: 'grab',
                    ...(fileSel.isSelected(asset.id)
                      ? {
                          background: '#1c2a36',
                          border: '1px solid #4a8ac0',
                        }
                      : {}),
                  }}
                  draggable
                  title={`${t('card.dragHint')}\n${t('selection.hint')}`}
                  onClick={(e) => {
                    // The card's own buttons act on that one file.
                    if ((e.target as HTMLElement).closest('button')) return;
                    fileSel.onItemClick(e, asset.id);
                  }}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'copyMove';
                    // Dragging a selected card drags the selection; any
                    // other card is selected alone first.
                    fileSel.ensureSelected(asset.id);
                    const ids = filesFor(asset.id);
                    e.dataTransfer.setData(DND_ASSET, asset.id);
                    e.dataTransfer.setData(DND_ASSETS, JSON.stringify(ids));
                    assetDrag.current = { id: asset.id, kind: asset.kind };
                  }}
                  onDragEnd={() => {
                    assetDrag.current = null;
                  }}
                >
                  {/* Thumbnail (image preview, lazy 3D render for models) */}
                  <AssetThumb asset={asset} />
                  <div
                    style={{
                      fontSize: 13,
                      color: '#e0e0e0',
                      fontWeight: 500,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {asset.name}
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <div style={extBadge}>
                      {asset.name.split('.').pop()?.toUpperCase()}
                    </div>
                    {asset.missing && (
                      <div
                        style={{
                          ...extBadge,
                          background: '#4a2020',
                          color: '#f0a0a0',
                        }}
                        title={t('card.missingHint')}
                      >
                        {t('card.missing')}
                      </div>
                    )}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      gap: 6,
                      marginTop: 2,
                      flexWrap: 'wrap',
                    }}
                  >
                    {asset.kind === 'model' && (
                      <button
                        className="vs-asset-add-to-scene"
                        style={{
                          background: '#1a3a5a',
                          border: 'none',
                          color: '#7ab',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        onClick={() => handleAddToScene(asset)}
                      >
                        {t('actions.addToScene')}
                      </button>
                    )}
                    {asset.kind === 'model' && canApplyModel && (
                      <button
                        className="vs-asset-apply-model"
                        style={{
                          background: '#1a3a2a',
                          border: 'none',
                          color: '#7c9',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={t('actions.applyToNodeTitle', {
                          name: selectedNode!.name,
                        })}
                        onClick={() => handleApplyModel(asset)}
                      >
                        {t('actions.applyToNode', {
                          name: selectedNode!.name,
                        })}
                      </button>
                    )}
                    {asset.kind === 'live2d' && (
                      <button
                        className="vs-asset-add-live2d"
                        style={{
                          background: '#1a3a5a',
                          border: 'none',
                          color: '#7ab',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        onClick={() => handleAddAsLive2d(asset)}
                      >
                        {t('actions.addToScene')}
                      </button>
                    )}
                    {asset.kind === 'live2d' && canApplyLive2d && (
                      <button
                        className="vs-asset-apply-live2d"
                        style={{
                          background: '#1a3a2a',
                          border: 'none',
                          color: '#7c9',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={t('actions.applyToNodeTitle', {
                          name: selectedNode!.name,
                        })}
                        onClick={() => handleApplyLive2dModel(asset)}
                      >
                        {t('actions.applyToNode', {
                          name: selectedNode!.name,
                        })}
                      </button>
                    )}
                    {asset.kind === 'animation' && canApplyAnim && (
                      <button
                        className="vs-asset-apply-animation"
                        style={{
                          background: '#1a3a2a',
                          border: 'none',
                          color: '#7c9',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={t('actions.applyAnimIdleTitle', {
                          name: selectedNode!.name,
                        })}
                        onClick={() => handleApplyAnimation(asset)}
                      >
                        {t('actions.applyAnimIdle')}
                      </button>
                    )}
                    {asset.kind === 'animation' && canApplyAnim && (
                      <button
                        className="vs-asset-apply-animation-base"
                        style={{
                          background: '#2a2a4a',
                          border: 'none',
                          color: '#99c',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={t('actions.applyAnimBaseTitle', {
                          name: selectedNode!.name,
                        })}
                        onClick={() => handleApplyAnimationAsBase(asset)}
                      >
                        {t('actions.applyAnimBase')}
                      </button>
                    )}
                    {asset.kind === 'animation' && !canApplyAnim && (
                      <span
                        style={{
                          fontSize: 10,
                          color: '#555',
                          alignSelf: 'center',
                        }}
                      >
                        {t('empty.selectAvatar')}
                      </span>
                    )}
                    {asset.kind === 'image' && (
                      <button
                        className="vs-asset-add-image"
                        style={{
                          background: '#1a2a4a',
                          border: 'none',
                          color: '#78b',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={
                          composeMode
                            ? t('actions.addAsBillboardTitle')
                            : t('actions.addAsBillboard3dTitle')
                        }
                        onClick={() =>
                          composeMode
                            ? handleAddAsLayer(asset, 'image')
                            : handleAddAsBillboard(asset)
                        }
                      >
                        {composeMode
                          ? t('actions.addAsLayer')
                          : t('actions.addAsBillboard')}
                      </button>
                    )}
                    {asset.kind === 'image' && canApplyTexture && (
                      <button
                        className="vs-asset-apply-texture"
                        style={{
                          background: '#2a1a3a',
                          border: 'none',
                          color: '#a7c',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={t('actions.applyTextureTitle', {
                          name: selectedNode!.name,
                        })}
                        onClick={() => handleApplyTexture(asset)}
                      >
                        {t('actions.applyTexture', {
                          name: selectedNode!.name,
                        })}
                      </button>
                    )}
                    {asset.kind === 'image' && canApplyCameraBg && (
                      <button
                        className="vs-asset-set-camera-bg"
                        style={{
                          background: '#1a2a1a',
                          border: 'none',
                          color: '#7c9',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={t('actions.setAsBgTitle', {
                          name: selectedNode!.name,
                        })}
                        onClick={() => handleApplyCameraBg(asset)}
                      >
                        {t('actions.setAsBg')}
                      </button>
                    )}
                    {asset.kind === 'image' && canApplyImageLayer && (
                      <button
                        className="vs-asset-apply-image-layer"
                        style={{
                          background: '#2a1a3a',
                          border: 'none',
                          color: '#a7c',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={t('actions.applyToLayerTitle', {
                          name: selectedComposeLayer!.name,
                        })}
                        onClick={() => handleApplyMediaSourceToLayer(asset)}
                      >
                        {t('actions.applyToLayer', {
                          name: selectedComposeLayer!.name,
                        })}
                      </button>
                    )}
                    {asset.kind === 'image' &&
                      !canApplyTexture &&
                      !canApplyCameraBg &&
                      selectedNode && (
                        <span
                          style={{
                            fontSize: 10,
                            color: '#555',
                            alignSelf: 'center',
                          }}
                        >
                          {t('empty.selectBillboardOrCamera')}
                        </span>
                      )}
                    {asset.kind === 'video' && (
                      <button
                        className="vs-asset-add-video"
                        style={{
                          background: '#1a2a4a',
                          border: 'none',
                          color: '#78b',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={
                          composeMode
                            ? t('actions.addAsVideoLayerTitle')
                            : t('actions.addAsVideo3dTitle')
                        }
                        onClick={() =>
                          composeMode
                            ? handleAddAsLayer(asset, 'video')
                            : handleAddAsVideo(asset)
                        }
                      >
                        {composeMode
                          ? t('actions.addAsLayer')
                          : t('actions.addAsVideo')}
                      </button>
                    )}
                    {asset.kind === 'video' && canApplyVideo && (
                      <button
                        className="vs-asset-apply-video"
                        style={{
                          background: '#2a1a3a',
                          border: 'none',
                          color: '#a7c',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={t('actions.applyVideoTitle', {
                          name: selectedNode!.name,
                        })}
                        onClick={() => handleApplyMediaSource(asset, 'video')}
                      >
                        {t('actions.applyToNode', {
                          name: selectedNode!.name,
                        })}
                      </button>
                    )}
                    {asset.kind === 'video' && canApplyVideoLayer && (
                      <button
                        className="vs-asset-apply-video-layer"
                        style={{
                          background: '#2a1a3a',
                          border: 'none',
                          color: '#a7c',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={t('actions.applyToLayerTitle', {
                          name: selectedComposeLayer!.name,
                        })}
                        onClick={() => handleApplyMediaSourceToLayer(asset)}
                      >
                        {t('actions.applyToLayer', {
                          name: selectedComposeLayer!.name,
                        })}
                      </button>
                    )}
                    {asset.kind === 'audio' && (
                      <button
                        className="vs-asset-add-audio"
                        style={{
                          background: '#1a3a2a',
                          border: 'none',
                          color: '#7c9',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        onClick={() => handleAddAsAudio(asset)}
                      >
                        {t('actions.addAsAudio')}
                      </button>
                    )}
                    {asset.kind === 'audio' && canApplyAudio && (
                      <button
                        className="vs-asset-apply-audio"
                        style={{
                          background: '#2a1a3a',
                          border: 'none',
                          color: '#a7c',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={t('actions.applyAudioTitle', {
                          name: selectedNode!.name,
                        })}
                        onClick={() => handleApplyMediaSource(asset, 'audio')}
                      >
                        {t('actions.applyToNode', {
                          name: selectedNode!.name,
                        })}
                      </button>
                    )}
                    {asset.kind === 'audio' && canApplyAudioLayer && (
                      <button
                        className="vs-asset-apply-audio-layer"
                        style={{
                          background: '#2a1a3a',
                          border: 'none',
                          color: '#a7c',
                          borderRadius: 4,
                          padding: '2px 8px',
                          cursor: 'pointer',
                          fontSize: 11,
                        }}
                        title={t('actions.applyToLayerTitle', {
                          name: selectedComposeLayer!.name,
                        })}
                        onClick={() => handleApplyMediaSourceToLayer(asset)}
                      >
                        {t('actions.applyToLayer', {
                          name: selectedComposeLayer!.name,
                        })}
                      </button>
                    )}
                    <button
                      className="vs-asset-delete"
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#666',
                        cursor: 'pointer',
                        fontSize: 14,
                        padding: '0 2px',
                      }}
                      onClick={() => void deleteFiles([asset.id])}
                      title={t('card.remove')}
                      aria-label={t('card.remove')}
                    >
                      ×
                    </button>
                  </div>
                </div>
              );
              const place = (
                ids: readonly string[],
                to: string | null,
                copy: boolean
              ) => {
                if (copy)
                  copyAssets(ids, to).catch((e: unknown) =>
                    notifyError(t('alerts.copyFailed'), e)
                  );
                else moveAssets(ids, to);
              };
              const droppedIds = (data: DataTransfer): string[] => {
                try {
                  const ids = JSON.parse(data.getData(DND_ASSETS)) as unknown;
                  if (Array.isArray(ids) && ids.length)
                    return ids.filter(
                      (x): x is string => typeof x === 'string'
                    );
                } catch {
                  /* a single file */
                }
                const id = data.getData(DND_ASSET);
                return id ? [id] : [];
              };
              const deleteEntry = (a: AssetFile): ContextMenuItem[] => {
                const ids = filesFor(a.id);
                return [
                  { kind: 'divider' },
                  {
                    kind: 'item',
                    danger: true,
                    label:
                      ids.length > 1
                        ? t('selection.deleteN', { count: ids.length })
                        : t('selection.delete'),
                    onClick: () => void deleteFiles(ids),
                  },
                ];
              };
              return (
                <div
                  className="vs-asset-grid"
                  tabIndex={-1}
                  style={{ outline: 'none' }}
                  onClick={(e) => {
                    // A click on empty space clears the selection.
                    if (
                      !(e.target as HTMLElement).closest(
                        '[data-attach-kind="asset"], button'
                      )
                    )
                      fileSel.clear();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && fileSel.ids.length) {
                      e.stopPropagation();
                      fileSel.clear();
                    } else if (
                      (e.ctrlKey || e.metaKey) &&
                      e.key.toLowerCase() === 'a'
                    ) {
                      e.preventDefault();
                      fileSel.selectAll();
                    } else if (isDeleteKey(e) && fileSel.ids.length) {
                      // The files, not the selected scene element.
                      e.preventDefault();
                      e.stopPropagation();
                      void deleteFiles(fileSel.ids);
                    }
                  }}
                >
                  <ThemeSections
                    sections={fileSections}
                    renderItem={renderCard}
                    accepts={(types) => types.includes(DND_ASSET)}
                    onDrop={(to, copy, data) => {
                      const ids = droppedIds(data);
                      if (ids.length) place(ids, to, copy);
                    }}
                    onPlace={(a, to, copy) => place(filesFor(a.id), to, copy)}
                    itemKey={(a) => a.id}
                    onItemMenu={(a) => fileSel.ensureSelected(a.id)}
                    menuCount={(a) => filesFor(a.id).length}
                    extraMenuItems={deleteEntry}
                    labels={{
                      theme: (name) => t('sections.theme', { name }),
                      project: t('sections.project'),
                      emptyTheme: t('sections.emptyTheme'),
                      help: t('sections.help'),
                    }}
                  />
                </div>
              );
            })()}
        </div>
      )}
    </div>
  );
}

/** 4px hit-strip along the top edge of the bottom dock. Dragging up enlarges
 *  the dock; the height is clamped in the store action. Highlights on hover so
 *  the user can find it. */
export function BottomDockResizeHandle() {
  const { t } = useTranslation('assets');
  const setBottomDockHeight = useEditorStore((s) => s.setBottomDockHeight);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = useEditorStore.getState().bottomDockHeight;
    const onMove = (me: PointerEvent) => {
      setBottomDockHeight(startH + (startY - me.clientY));
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.body.style.cursor = 'ns-resize';
    document.body.style.userSelect = 'none';
  };

  return (
    <div
      onPointerDown={onPointerDown}
      title={t('resize.dragTitle')}
      style={{
        position: 'absolute',
        top: -2,
        left: 0,
        right: 0,
        height: 6,
        cursor: 'ns-resize',
        zIndex: 10,
      }}
    />
  );
}
