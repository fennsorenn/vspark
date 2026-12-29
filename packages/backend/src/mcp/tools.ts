/**
 * The single source of truth for the vspark MCP tool catalog. Each tool is a
 * name + description + a zod input shape + a handler that drives the REST API
 * through a {@link VsparkClient}. server.ts registers these on an McpServer;
 * the assistant agent lists/calls them through an in-memory MCP client.
 *
 * Tool descriptions deliberately encode the non-obvious API semantics that an
 * agent cannot discover by introspection (and that the API does NOT validate):
 *   - scene-node `components` vs `properties` are two different bags;
 *   - compose-layer `config` is SHALLOW-MERGED on update (send only changed keys);
 *   - logic graphs are created empty, then wired with set_logic_descriptor;
 *   - signal-node port/kind names come from the node-kind catalog, not guesses.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z, type ZodRawShape } from 'zod';
import {
  listAllParamPaths,
  type ParamTargetKind,
} from '@vspark/shared/paramPaths';
import { CAMERA_EFFECT_KINDS } from '@vspark/shared/cameraEffects';
import { validateFeedTemplate } from '@vspark/shared/feedValidation';
import { toGraphDescriptor } from '@vspark/shared/signal';
import type { VsparkClient } from './client.js';

/** Logic graphs are stored with nodes/edges keyed by id (so concurrent mesh
 *  edits merge), but the MCP hands the model the list form — the same shape
 *  set_logic_descriptor takes, so a read-modify-write round-trips unchanged.
 *  **Decided:** the MCP surface deliberately differs from REST here. */
function withListDescriptor(record: unknown): unknown {
  if (!record || typeof record !== 'object') return record;
  const r = record as { descriptor?: unknown };
  if (r.descriptor === undefined) return record;
  return {
    ...r,
    descriptor: toGraphDescriptor(
      r.descriptor as Parameters<typeof toGraphDescriptor>[0]
    ),
  };
}

/** scene_node → /api/scene-nodes/:id, compose_layer → /api/compose-layers/:id */
function ownerBase(ownerKind: unknown): string {
  return ownerKind === 'compose_layer' ? 'compose-layers' : 'scene-nodes';
}

export interface ToolSpec {
  name: string;
  description: string;
  inputShape: ZodRawShape;
  handler: (
    client: VsparkClient,
    args: Record<string, unknown>
  ) => Promise<unknown>;
}

/** A tool result that carries one or more images back to the model (the MCP
 *  server forwards these as image content; the assistant agent re-attaches them
 *  to the tool message — gemma accepts images in tool-role messages). Handlers
 *  return this instead of a plain JSON value when they produce a picture. */
export interface ToolMediaResult {
  __media: true;
  text?: string;
  images: { mimeType: string; base64: string }[];
}
export function mediaResult(
  text: string,
  images: { mimeType: string; base64: string }[]
): ToolMediaResult {
  return { __media: true, text, images };
}
export function isToolMediaResult(x: unknown): x is ToolMediaResult {
  return (
    !!x && typeof x === 'object' && (x as ToolMediaResult).__media === true
  );
}

const SCENE_NODE_KINDS =
  'avatar, model, prop, live2d, light, camera, group, godray_caster, particle, billboard, video, audio, text_troika, text_canvas, feed';
const LAYER_KINDS =
  'camera_view, scene_include, image, video, audio, browser, text, feed, frame, cutout, group';

/** The transform's numeric fields (x/y/z, rx/ry/rz, sx/sy/sz, opacity) with
 *  their defaults, taken from the param-path registry's
 *  `components.transform.*` entries so this list follows it. */
const TRANSFORM_PARAM_FIELDS: Record<string, unknown> = Object.fromEntries(
  listAllParamPaths('scene_node')
    .filter((s) => s.docPath.startsWith('components.transform.'))
    .map((s) => [
      s.docPath.slice('components.transform.'.length),
      s.defaultValue,
    ])
);

/** Canonical shapes for the scene-node `components` bag (flat fields). Surfaced
 *  via lookup_component_schema so create/update_scene_node descriptions stay lean. */
const COMPONENT_SCHEMAS: Record<string, unknown> = {
  transform: {
    type: 'transform',
    ...TRANSFORM_PARAM_FIELDS,
    // Shadow flags for the node's meshes; not graph-settable, so not in the
    // param-path registry.
    castShadow: true,
    receiveShadow: true,
    note: 'position is flat x/y/z (NOT nested), rotation rx/ry/rz in RADIANS (90° = 1.5708), scale sx/sy/sz, opacity 0..1',
  },
  light: {
    type: 'light',
    lightType: 'point | directional | ambient | spot',
    color: '#rrggbb',
    intensity: 1,
    castShadow: false,
    shadowMapSize: 1024,
    shadowBias: -0.0005,
    shadowNormalBias: 0.02,
    shadowCameraSize: 10,
    shadowCameraFar: 50,
    note: "directional and spot lights shine along the node's local -Z: aim them with the transform's rotation (rx = -1.5708 points straight down)",
  },
  camera: {
    type: 'camera',
    projection: 'orthographic | perspective',
    fov: 50,
    orthoSize: 2,
    near: 0.1,
    far: 1000,
  },
  feed: {
    type: 'feed',
    template: '<htm template, chat data exposed as `chat`>',
    css: '...',
  },
};

/**
 * Warn about `components` entries that look mistyped, without rejecting them.
 *
 * The scene-node `components` bag is a free-form JSON blob — no schema is
 * enforced anywhere in the stack, and consumers read whatever fields they know
 * about. That flexibility is deliberate, so this must NOT reject: a strict
 * validator would refuse valid-but-undocumented fields and break writes that
 * work today.
 *
 * But silence is worse for an agent. A misspelled field (`kind` for `lightType`,
 * `directonal` for `directional`) previously stored fine and returned 200, so the
 * caller had no signal at all and the object simply never rendered as asked. A
 * smaller model guesses field names often; it needs the correction in the tool
 * result where it can act on it.
 *
 * Checks two things per known component, both purely advisory:
 *  - field names not in `COMPONENT_SCHEMAS` (likely typos or invented fields)
 *  - values outside a documented `a | b | c` enum
 */
function componentWarnings(
  components: Record<string, unknown> | undefined
): string[] {
  if (!components) return [];
  const out: string[] = [];
  for (const [name, raw] of Object.entries(components)) {
    const schema = COMPONENT_SCHEMAS[name] as
      | Record<string, unknown>
      | undefined;
    if (!schema || typeof raw !== 'object' || raw === null) continue;
    const known = Object.keys(schema);
    for (const [field, value] of Object.entries(
      raw as Record<string, unknown>
    )) {
      if (!known.includes(field)) {
        out.push(
          `${name}.${field} is not a known field (expected one of: ${known.join(', ')})`
        );
        continue;
      }
      // Documented enums are written as 'a | b | c' in the schema table.
      const spec = schema[field];
      if (
        typeof spec === 'string' &&
        spec.includes(' | ') &&
        typeof value === 'string'
      ) {
        const allowed = spec.split(' | ').map((s) => s.trim());
        if (!allowed.includes(value))
          out.push(
            `${name}.${field}="${value}" is not one of: ${allowed.join(', ')}`
          );
      }
    }
  }
  return out;
}

/** Attach advisory warnings to a write result without changing its shape. */
function withWarnings<T>(result: T, warnings: string[]): T {
  if (!warnings.length) return result;
  return {
    ...(result as object),
    _warnings: warnings,
    _note:
      'The write succeeded as sent. These fields look wrong and were stored ' +
      'verbatim — call lookup_component_schema and update_scene_node to fix them.',
  } as T;
}

/** Real `vs-` control handles by UI area, for ui_highlight_control. Surfaced via
 *  list_ui_controls so the agent uses real handles instead of inventing them. */
const UI_CONTROLS: Record<string, string[]> = {
  topbar: [
    'vs-topbar-home',
    'vs-topbar-media',
    'vs-topbar-connections',
    'vs-topbar-output',
    'vs-topbar-assistant',
    'vs-topbar-settings',
    'vs-topbar-update-available',
  ],
  settings: [
    'vs-settings-tab-audio',
    'vs-audio-mode-auto',
    'vs-audio-mode-manual',
    'vs-audio-mode-web',
    'vs-audio-mode-app',
    'vs-audio-device',
    'vs-settings-tab-accounts',
    'vs-settings-tab-updates',
    'vs-settings-tab-plugins',
    'vs-settings-close',
  ],
  uploads: [
    'vs-upload',
    'vs-upload-menu',
    'vs-upload-files',
    'vs-upload-live2d',
    'vs-upload-live2d-zip',
    'vs-upload-help',
  ],
  assets: [
    'vs-asset-search',
    'vs-asset-apply-model',
    'vs-asset-add-image',
    'vs-asset-add-video',
    'vs-asset-add-audio',
    'vs-asset-add-to-scene',
  ],
  scene: ['vs-scene-add-node', 'vs-add-scene'],
  compose: ['vs-compose-add-layer', 'vs-compose-new-scene'],
  clips: [
    'vs-clip-play',
    'vs-clip-pause',
    'vs-clip-stop',
    'vs-clip-loop',
    'vs-clip-add',
    'vs-clip-add-lane',
  ],
  presets: [
    'vs-preset-save',
    'vs-preset-use',
    'vs-preset-import',
    'vs-preset-export',
  ],
  tabs: [
    'vs-tab-create',
    'vs-tab-models',
    'vs-tab-animations',
    'vs-tab-images',
    'vs-tab-videos',
    'vs-tab-audio',
    'vs-tab-components',
    'vs-tab-effects',
    'vs-tab-clips',
    'vs-tab-presets',
    'vs-tab-looks',
  ],
};

/** MCP tool annotations, as the SDK's `registerTool` config takes them. */
export interface ToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint?: boolean;
  openWorldHint: boolean;
}

const READ_ONLY_VERBS = [
  'list',
  'get',
  'lookup',
  'view',
  'render',
  'screenshot',
];
/** Verbs that only add or play something; nothing existing is overwritten. */
const ADDITIVE_VERBS = [
  'create',
  'add',
  'attach',
  'instantiate',
  'play',
  'control',
  'ui',
];

/**
 * Behaviour hints for MCP clients, derived from the tool's leading verb so a new
 * tool is classified by naming it. The MCP spec treats a tool that is not
 * read-only as destructive unless it says otherwise, so additive verbs say so;
 * everything else (delete, clear, update, set — anything that removes or
 * overwrites) is marked destructive, so clients can ask before running it.
 * All tools act only on this vspark instance, never the open world.
 */
export function toolAnnotations(name: string): ToolAnnotations {
  const verb = name.split('_')[0];
  if (READ_ONLY_VERBS.includes(verb))
    return { readOnlyHint: true, openWorldHint: false };
  return {
    readOnlyHint: false,
    destructiveHint: !ADDITIVE_VERBS.includes(verb),
    openWorldHint: false,
  };
}

export function buildToolSpecs(): ToolSpec[] {
  return [
    // ---- Discovery ----
    {
      name: 'list_projects',
      description: 'List all vspark projects (id + name).',
      inputShape: {},
      handler: (c) => c.get('/api/projects'),
    },
    {
      name: 'create_project',
      description:
        'Create a new, empty vspark project. Returns its id. A project is the ' +
        'top-level container — every other tool is scoped to one — so this is the ' +
        'starting point when list_projects is empty. The project has NO scene: ' +
        'follow with create_scene, then create_scene_node to add a camera and ' +
        'whatever else the user asked for.',
      inputShape: {
        name: z.string(),
        description: z.string().optional(),
      },
      handler: (c, a) =>
        c.post('/api/projects', {
          name: a.name,
          ...(a.description !== undefined
            ? { description: a.description }
            : {}),
        }),
    },
    {
      name: 'list_scenes',
      description:
        'List the 3D scenes and their nodes for a project. A scene is a scene_node with kind="scene"; its id is the sceneId used to create nodes.',
      inputShape: { projectId: z.string() },
      handler: (c, a) => c.get(`/api/projects/${a.projectId}/scenes`),
    },
    {
      name: 'create_scene',
      description:
        'Create a new, EMPTY 3D scene in a project. Returns the scene id. The ' +
        'scene has no camera, lights or other objects — add whatever the user ' +
        'asked for with create_scene_node. Note a scene needs a camera to render.',
      inputShape: { projectId: z.string(), name: z.string() },
      handler: (c, a) =>
        c.post(`/api/projects/${a.projectId}/scenes`, { name: a.name }),
    },
    {
      name: 'list_scene_nodes',
      description: 'List the nodes (objects) within a scene.',
      inputShape: { sceneId: z.string() },
      handler: (c, a) => c.get(`/api/scenes/${a.sceneId}/nodes`),
    },

    // ---- Presets (PREFER these over building from scratch) ----
    {
      name: 'list_presets',
      description:
        'List instantiable presets (built-in prewired ones + the project’s saved ones); each entry is ' +
        '{id, name, description, rootKind, builtin}. Check this first for common building blocks (chat/feed ' +
        'overlay, event alert, particle effect, lighting rig) and instantiate_preset the closest match. ' +
        'rootKind ("compose_layer" or "scene_node") tells instantiate_preset where it goes.',
      inputShape: { projectId: z.string() },
      handler: async (c, a) => {
        const tag = (arr: unknown, builtin: boolean) =>
          (Array.isArray(arr) ? arr : []).map((p: Record<string, unknown>) => ({
            id: p.id,
            name: p.name,
            description: p.description,
            rootKind: p.rootKind,
            builtin,
          }));
        const builtin = await c.get('/api/presets/builtin');
        const project = await c.get(`/api/projects/${a.projectId}/presets`);
        return { presets: [...tag(builtin, true), ...tag(project, false)] };
      },
    },
    {
      name: 'instantiate_preset',
      description:
        'Instantiate a preset (id from list_presets) into a project. This creates the ENTIRE ' +
        'prewired subtree — objects, compose layers, feed templates, logic graphs, track clips — ' +
        'in a single step, with all internal ids freshly minted. ' +
        'Target by the preset’s rootKind: for a "compose_layer" preset pass rootComposeSceneId ' +
        '(a compose scene id — create one first with create_compose_scene if the project has none); ' +
        'for a "scene_node" preset pass rootSceneNodeId (a scene id). ' +
        'Optional: parentId nests the result under an existing node/layer; boneAttachment attaches a ' +
        'scene-node preset to a bone of the parent avatar/model (a VRM humanoid bone name such as ' +
        '"head", or "raw:<bone name>" for a bone by the rig\'s own name). Returns {rootId, idMap, missingAssets}. ' +
        'After instantiating, read the new subtree back and adjust only what the user asked to change ' +
        '(e.g. rename it, set the account, edit the template) rather than rebuilding it.',
      inputShape: {
        presetId: z.string(),
        projectId: z.string(),
        rootSceneNodeId: z.string().optional(),
        rootComposeSceneId: z.string().optional(),
        parentId: z.string().optional(),
        boneAttachment: z.string().optional(),
      },
      handler: async (c, a) => {
        const presetId = String(a.presetId);
        const full = (await (presetId.startsWith('builtin:')
          ? c.get(`/api/presets/builtin/${presetId}`)
          : c.get(`/api/presets/${presetId}`))) as { payload?: unknown };
        const payload = full?.payload ?? full;
        const body: Record<string, unknown> = {
          payload,
          projectId: a.projectId,
          // A library preset is placed as new (unique names, the project
          // themes' looks), as the editor's palette does; a project preset
          // is the user's own and keeps what it has.
          ...(presetId.startsWith('builtin:') || presetId.startsWith('plugin:')
            ? { place: true }
            : {}),
        };
        for (const k of [
          'rootSceneNodeId',
          'rootComposeSceneId',
          'parentId',
          'boneAttachment',
        ]) {
          if (a[k] != null) body[k] = a[k];
        }
        return c.post('/api/presets/instantiate', body);
      },
    },

    // ---- Scene nodes (objects) ----
    {
      name: 'create_scene_node',
      description:
        `Create an object in a scene. kind is one of: ${SCENE_NODE_KINDS}. ` +
        'TWO separate bags, do not confuse: `components` = ECS components (transform, light, feed, …) ' +
        'with FLAT fields (position is x/y/z, NOT nested); `properties` = node-level settings ' +
        '(blendTransitionTime, …). Transform/light go in components, never properties. ' +
        'Call lookup_component_schema for the exact component field shapes before filling them in.',
      inputShape: {
        sceneId: z.string(),
        name: z.string(),
        kind: z.string(),
        parentId: z.string().optional(),
        boneAttachment: z.string().optional(),
        filePath: z.string().optional(),
        components: z.record(z.string(), z.unknown()).optional(),
        properties: z.record(z.string(), z.unknown()).optional(),
      },
      handler: async (c, a) => {
        const { sceneId, ...body } = a;
        const warnings = componentWarnings(
          a.components as Record<string, unknown> | undefined
        );
        return withWarnings(
          await c.post(`/api/scenes/${sceneId}/nodes`, body),
          warnings
        );
      },
    },
    {
      name: 'update_scene_node',
      description:
        'Patch an object. Only provided fields change. `properties` shallow-merges onto the existing bag; ' +
        '`components` REPLACES the whole components bag (resend every component you want to keep). ' +
        'Use the same flat component shapes as create_scene_node.',
      inputShape: {
        id: z.string(),
        name: z.string().optional(),
        kind: z.string().optional(),
        parentId: z.string().nullable().optional(),
        filePath: z.string().optional(),
        components: z.record(z.string(), z.unknown()).optional(),
        properties: z.record(z.string(), z.unknown()).optional(),
        hidden: z.boolean().optional(),
      },
      handler: async (c, a) => {
        const { id, ...body } = a;
        const warnings = componentWarnings(
          a.components as Record<string, unknown> | undefined
        );
        return withWarnings(
          await c.put(`/api/scene-nodes/${id}`, body),
          warnings
        );
      },
    },
    {
      name: 'delete_scene_node',
      description: 'Delete an object (cascades to its behaviors/effects).',
      inputShape: { id: z.string() },
      handler: (c, a) => c.del(`/api/scene-nodes/${a.id}`),
    },
    {
      name: 'lookup_component_schema',
      description:
        'Get the exact field shape for a scene-node `components` entry (transform, light, camera, feed). ' +
        'Omit `component` for all. Use before filling create/update_scene_node components — fields are flat ' +
        '(transform position is x/y/z, not nested).',
      inputShape: { component: z.string().optional() },
      handler: async (_c, a) =>
        a.component
          ? (COMPONENT_SCHEMAS[String(a.component)] ?? {
              error: `unknown component "${String(a.component)}"; known: ${Object.keys(COMPONENT_SCHEMAS).join(', ')}`,
            })
          : COMPONENT_SCHEMAS,
    },

    // ---- Compose scenes + layers (2D overlays) ----
    {
      name: 'list_compose_scenes',
      description: 'List the 2D compose (overlay) scenes for a project.',
      inputShape: { projectId: z.string() },
      handler: (c, a) => c.get(`/api/projects/${a.projectId}/compose-scenes`),
    },
    {
      name: 'create_compose_scene',
      description:
        'Create a 2D compose (overlay) scene container in a project. Defaults to 1920x1080. Returns its id.',
      inputShape: {
        projectId: z.string(),
        name: z.string(),
        width: z.number().optional(),
        height: z.number().optional(),
      },
      handler: (c, a) => {
        const { projectId, ...body } = a;
        return c.post(`/api/projects/${projectId}/compose-scenes`, body);
      },
    },
    {
      name: 'list_compose_layers',
      description: 'List the layers inside a compose scene.',
      inputShape: { composeSceneId: z.string() },
      handler: (c, a) =>
        c.get(`/api/compose-scenes/${a.composeSceneId}/layers`),
    },
    {
      name: 'create_compose_layer',
      description:
        `Create a layer in a compose scene. kind is one of: ${LAYER_KINDS}.\n` +
        'A "feed" layer renders live data through a template held in config.template (htm/JSX-ish: ' +
        '`{chat.map(m => `<div>${m.text}</div>`).join("")}`) styled by config.css. The chat data is exposed ' +
        'in the template as the bare variable `chat` (an array of message objects with .text). config.css ' +
        'is normal CSS and may reference image assets by url (from list_assets): `.msg { border-image: ' +
        'url(<asset url>) 30 round }` for a per-message border, `.chat { border-image: url(<asset url>) 40 ' +
        'stretch }` for a border around the whole box. For a border image, call view_asset first to SEE it, ' +
        'then set border-image-slice from how deep the ornament runs from each edge (a chunky corner frame ' +
        'wants a large slice like 100–130, a thin rule wants ~15–30) and give the element enough ' +
        'border-width/padding for the art to show; use `round`/`repeat` for tiling edges, `stretch` for a ' +
        'single corner frame. render_feed_template lets you preview the result before applying.\n' +
        'A "frame" layer draws only a frame around its box, through a look: config.look = { id, vars } with id ' +
        'one of builtin:frame.solid, .dashed, .double, .glow, .gradient (vars color, color2, thickness, radius) or ' +
        'builtin:frame.image (vars image = an asset id, slice "T R B L", width, repeat stretch|repeat|round|space, ' +
        'fill true/false); id null = own code in config.css (`:scope` is the box) and optional config.template. ' +
        'The older config.mode / config.style shape is still read. Image, video, camera_view, browser, feed and cutout ' +
        'layers can carry a frame of their own in config.frame (same { id, vars } shape; null = none). A feed ' +
        'layer placed as a widget renders config.look the same way (its config.template / config.css are only ' +
        'used when look.id is null). A "text" layer can take a text look in config.look: builtin:text.plain, ' +
        '.outline, .shadow, .pill, .banner (vars font, color, weight, letter-spacing, line-height, uppercase, ' +
        'outline-width, outline-color, shadow-x, shadow-y, shadow-blur, shadow-color, background, padding, radius); ' +
        'its own config.fontFamily / color / weight override the look; no config.look = drawn as before looks. ' +
        'A "cutout" layer draws nothing itself and makes the layers below it (same parent) see-through across ' +
        'its box, so a game capture in OBS shows through; give it a window in config.frame (same { id, vars } shape).',
      inputShape: {
        composeSceneId: z.string(),
        name: z.string(),
        kind: z.string(),
        config: z.record(z.string(), z.unknown()).optional(),
        assetId: z.string().optional(),
        x: z.number().optional(),
        y: z.number().optional(),
        width: z.number().optional(),
        height: z.number().optional(),
        rotation: z.number().optional(),
        anchorH: z.enum(['left', 'center', 'right']).optional(),
        anchorV: z.enum(['top', 'center', 'bottom']).optional(),
      },
      handler: (c, a) => {
        const { composeSceneId, ...body } = a;
        return c.post(`/api/compose-scenes/${composeSceneId}/layers`, body);
      },
    },
    {
      name: 'delete_compose_layer',
      description:
        'Delete a compose layer (or a whole compose scene by passing its id). Destructive — confirm the id first.',
      inputShape: { id: z.string() },
      handler: (c, a) => c.del(`/api/compose-layers/${a.id}`),
    },
    {
      name: 'update_compose_layer',
      description:
        'Patch a layer. The `config` object is SHALLOW-MERGED into the stored config — send ONLY the fields you ' +
        'want to change. To restyle a feed layer, send just `{config:{css:"…"}}`; do NOT resend `template` (you ' +
        'would only risk corrupting it). If you DO change `template`, it is htm/JSX-ish: interpolate with `${…}` ' +
        '(not `{…}`) and wrap nested markup in html`…`, e.g. ' +
        '`<div class="chat">${chat.map((m) => html`<div class="msg">${m.text}</div>`)}</div>`. Invalid template/css ' +
        'is rejected with a clear error — fix it rather than resending the same thing.',
      inputShape: {
        id: z.string(),
        name: z.string().optional(),
        config: z.record(z.string(), z.unknown()).optional(),
        x: z.number().optional(),
        y: z.number().optional(),
        width: z.number().optional(),
        height: z.number().optional(),
        rotation: z.number().optional(),
        visible: z.boolean().optional(),
      },
      handler: (c, a) => {
        const { id, ...body } = a;
        return c.put(`/api/compose-layers/${id}`, body);
      },
    },

    // ---- Logic graphs (signal graphs) ----
    {
      name: 'list_node_kinds',
      description:
        'List signal-node kinds for logic graphs, each with a short description of WHAT IT DOES. Call ' +
        'this to discover the right node before wiring instead of guessing kind names — e.g. start_clip ' +
        'plays a track clip when triggered, overlive_chat_message fires on each chat message. ' +
        'Pass `tag` to fetch only the relevant family and save context: one of clips, overlive, scene, ' +
        'math, utility, input, output, mocap, calibration. Omit `tag` for all kinds. Then use ' +
        'lookup_node_kind for exact ports.',
      inputShape: { tag: z.string().optional() },
      handler: async (c, a) => {
        const data = (await c.get('/api/signal/node-kinds')) as Array<{
          kind: string;
          display?: { label?: string; description?: string; tags?: string[] };
        }>;
        const tag = a.tag ? String(a.tag).toLowerCase() : null;
        return data
          .filter(
            (m) =>
              !tag ||
              (m.display?.tags ?? []).some((t) => t.toLowerCase() === tag)
          )
          .map((m) => ({
            kind: m.kind,
            description: m.display?.description ?? m.display?.label,
          }));
      },
    },
    {
      name: 'lookup_node_kind',
      description:
        'Get the exact input ports, output ports (with types/transport), of one signal-node kind. ' +
        'ALWAYS look up port names here before wiring edges — the API does not validate them and a wrong ' +
        'port name silently produces a dead graph.',
      inputShape: { kind: z.string() },
      handler: async (c, a) => {
        const data = (await c.get('/api/signal/node-kinds')) as Array<{
          kind: string;
          display?: { label?: string; description?: string };
          inputPorts?: { name: string; typeTag?: string; transport?: string }[];
          outputPorts?: {
            name: string;
            typeTag?: string;
            transport?: string;
          }[];
        }>;
        const m = data.find((x) => x.kind === a.kind);
        if (!m) return { error: `unknown node kind: ${a.kind}` };
        const fmt = (
          p?: { name: string; typeTag?: string; transport?: string }[]
        ) =>
          (p ?? []).map((x) => ({
            name: x.name,
            type: x.typeTag,
            transport: x.transport,
          }));
        return {
          kind: m.kind,
          label: m.display?.label,
          description: m.display?.description,
          inputs: fmt(m.inputPorts),
          outputs: fmt(m.outputPorts),
        };
      },
    },
    {
      name: 'list_project_logic',
      description:
        'List the project-scoped logic graphs (each with its full descriptor).',
      inputShape: { projectId: z.string() },
      handler: async (c, a) => {
        const rows = await c.get(`/api/projects/${a.projectId}/logic`);
        return Array.isArray(rows) ? rows.map(withListDescriptor) : rows;
      },
    },
    {
      name: 'create_project_logic',
      description:
        'Create an EMPTY project logic graph. Returns its id. The descriptor is NOT set here — wire the nodes ' +
        'and edges with set_logic_descriptor in a second step.',
      inputShape: { projectId: z.string(), name: z.string() },
      handler: (c, a) =>
        c.post(`/api/projects/${a.projectId}/logic`, { name: a.name }),
    },
    {
      name: 'get_logic',
      description: 'Read back a logic graph (descriptor + metadata) by id.',
      inputShape: { id: z.string() },
      handler: async (c, a) =>
        withListDescriptor(await c.get(`/api/logic/${a.id}`)),
    },
    {
      name: 'delete_logic',
      description:
        'Delete a logic graph by id (stops the running instance first). Destructive — confirm the id first.',
      inputShape: { id: z.string() },
      handler: (c, a) => c.del(`/api/logic/${a.id}`),
    },
    {
      name: 'update_logic',
      description:
        'Rename a logic graph or enable/disable it. Use this to rename — set_logic_descriptor only ' +
        'changes the nodes/edges, NOT the name.',
      inputShape: {
        id: z.string(),
        name: z.string().optional(),
        enabled: z.boolean().optional(),
      },
      handler: (c, a) => {
        const { id, ...body } = a;
        return c.put(`/api/logic/${id}`, body);
      },
    },
    {
      name: 'set_logic_descriptor',
      description:
        'Replace a logic graph descriptor (the nodes + edges). Shape:\n' +
        '{ id, label, readonly:false,\n' +
        '  nodes:[{ id, kind, position:{x,y}, defaultConfig:{...} }],\n' +
        '  edges:[{ fromNodeId, fromPort, toNodeId, toPort }] }\n' +
        'Same shape get_logic returns. Node `kind` must be a real ' +
        'signal-node kind and port names must match lookup_node_kind exactly — neither is validated server-side, so ' +
        'verify them or the graph silently no-ops.',
      inputShape: {
        id: z.string(),
        descriptor: z.object({}).passthrough(),
      },
      handler: (c, a) =>
        c.put(`/api/logic/${a.id}`, { descriptor: a.descriptor }),
    },

    // ---- Timeline / track clips ----
    {
      name: 'lookup_param_paths',
      description:
        'List the paramPaths that track-clip lanes and set_*_param logic nodes can target for a ' +
        'given targetKind ("scene_node" or "compose_layer"). Returns {path, type, animatable, kinds?} ' +
        'entries — only animatable Float paths (e.g. position.x, rotation.z, opacity, and for layers ' +
        'x/y/width/height/rotation) can be animated by a track-clip lane. Use these EXACT path strings; ' +
        'they are not validated server-side.',
      inputShape: { targetKind: z.enum(['scene_node', 'compose_layer']) },
      handler: async (_c, a) =>
        listAllParamPaths(a.targetKind as ParamTargetKind),
    },
    {
      name: 'list_track_clips',
      description:
        'List the timeline track clips owned by a scene node or a compose layer.',
      inputShape: {
        ownerKind: z.enum(['scene_node', 'compose_layer']),
        ownerId: z.string(),
      },
      handler: (c, a) =>
        c.get(`/api/${ownerBase(a.ownerKind)}/${a.ownerId}/track-clips`),
    },
    {
      name: 'create_track_clip',
      description:
        'Create a timeline track clip owned by a scene node or compose layer. A clip is a container ' +
        'for animation lanes. mode "override" replaces the target value; "relative" adds onto it. ' +
        'duration is in seconds. After creating, add lanes with add_track_clip_lane, then keyframes ' +
        'with set_track_clip_keyframes, then play it with control_track_clip.',
      inputShape: {
        ownerKind: z.enum(['scene_node', 'compose_layer']),
        ownerId: z.string(),
        name: z.string(),
        duration: z.number().optional(),
        loop: z.boolean().optional(),
        mode: z.enum(['override', 'relative']).optional(),
        autoplay: z.boolean().optional(),
      },
      handler: (c, a) => {
        const { ownerKind, ownerId, ...body } = a;
        return c.post(
          `/api/${ownerBase(ownerKind)}/${ownerId}/track-clips`,
          body
        );
      },
    },
    {
      name: 'update_track_clip',
      description:
        'Patch a track clip’s top-level fields (name, duration, loop, mode, autoplay).',
      inputShape: {
        id: z.string(),
        name: z.string().optional(),
        duration: z.number().optional(),
        loop: z.boolean().optional(),
        mode: z.enum(['override', 'relative']).optional(),
        autoplay: z.boolean().optional(),
      },
      handler: (c, a) => {
        const { id, ...body } = a;
        return c.put(`/api/track-clips/${id}`, body);
      },
    },
    {
      name: 'delete_track_clip',
      description:
        'Delete a track clip and all of its lanes/keyframes. Destructive — confirm the id first.',
      inputShape: { id: z.string() },
      handler: (c, a) => c.del(`/api/track-clips/${a.id}`),
    },
    {
      name: 'add_track_clip_lane',
      description:
        'Add a lane to a track clip. A lane animates ONE scalar paramPath on ONE target ' +
        '(targetKind "scene_node"|"compose_layer", targetId, paramPath from lookup_param_paths — ' +
        "must be an animatable Float path). defaultValue (the lane's value with no keyframes, and in " +
        '"relative" mode the value its keyframes are offsets from) defaults to the target\'s current value. ' +
        'Returns the lane id; add keyframes with set_track_clip_keyframes.',
      inputShape: {
        clipId: z.string(),
        targetKind: z.enum(['scene_node', 'compose_layer']),
        targetId: z.string(),
        paramPath: z.string(),
        defaultValue: z.number().optional(),
      },
      handler: (c, a) => {
        const { clipId, ...body } = a;
        return c.post(`/api/track-clips/${clipId}/lanes`, body);
      },
    },
    {
      name: 'delete_track_clip_lane',
      description: 'Delete a track-clip lane and its keyframes.',
      inputShape: { id: z.string() },
      handler: (c, a) => c.del(`/api/track-clip-lanes/${a.id}`),
    },
    {
      name: 'set_track_clip_keyframes',
      description:
        'Replace ALL keyframes on a lane (send the complete set, not a delta). Each keyframe: ' +
        '{t (seconds), value (number), easing?:"linear"|"step"|"bezier"}. They are auto-sorted by t. ' +
        'Example: animate from 0→5 over 2s = [{t:0,value:0},{t:2,value:5}].',
      inputShape: {
        laneId: z.string(),
        keyframes: z.array(
          z.object({
            t: z.number(),
            value: z.number(),
            easing: z.enum(['linear', 'step', 'bezier']).optional(),
          })
        ),
      },
      handler: (c, a) =>
        c.put(`/api/track-clip-lanes/${a.laneId}/keyframes`, {
          keyframes: a.keyframes,
        }),
    },
    {
      name: 'control_track_clip',
      description:
        'Transport control for a track clip: action "trigger" (play from start), "stop", "pause", ' +
        '"resume", or "seek" (requires t = seconds). Use this to preview or run a clip.',
      inputShape: {
        id: z.string(),
        action: z.enum(['trigger', 'stop', 'pause', 'resume', 'seek']),
        t: z.number().optional(),
      },
      handler: (c, a) =>
        c.post(
          `/api/track-clips/${a.id}/${a.action}`,
          a.action === 'seek' ? { t: a.t } : undefined
        ),
    },

    // ---- Behaviors (avatar/scene-node drivers) ----
    {
      name: 'list_behavior_kinds',
      description:
        'List the behavior kinds that can be attached to a scene node (vmc_receiver, breathing, ' +
        'manual_calibration, lipsync_processor, mediapipe_tracker, api_controller, …). Each entry ' +
        'includes a `defaultConfig` — copy that shape and override fields when calling attach_behavior. ' +
        '`applicableTo` lists which node kinds it suits.',
      inputShape: {},
      handler: (c) => c.get('/api/behavior-kinds'),
    },
    {
      name: 'list_behaviors',
      description: 'List the behaviors currently attached to a scene node.',
      inputShape: { nodeId: z.string() },
      handler: (c, a) => c.get(`/api/scene-nodes/${a.nodeId}/behaviors`),
    },
    {
      name: 'attach_behavior',
      description:
        'Attach a behavior to a scene node (drives it at runtime). `kind` must be a real behavior ' +
        'kind from list_behavior_kinds; `config` should follow that kind’s defaultConfig shape (it is ' +
        'an opaque per-kind blob, not validated here). E.g. vmc_receiver → {host,port,mirror}; ' +
        'lipsync_processor → {sensitivity}. To use play_animation/set_blendshapes on a node, attach an ' +
        'api_controller behavior first.',
      inputShape: {
        nodeId: z.string(),
        kind: z.string(),
        config: z.object({}).passthrough().optional(),
        enabled: z.boolean().optional(),
      },
      handler: (c, a) => {
        const { nodeId, ...body } = a;
        return c.post(`/api/scene-nodes/${nodeId}/behaviors`, body);
      },
    },
    {
      name: 'update_behavior',
      description:
        'Update a behavior’s enabled flag and/or config. config REPLACES the stored config — send the ' +
        'complete object, not a partial.',
      inputShape: {
        id: z.string(),
        enabled: z.boolean().optional(),
        config: z.object({}).passthrough().optional(),
      },
      handler: (c, a) => {
        const { id, ...body } = a;
        return c.put(`/api/behaviors/${id}`, body);
      },
    },
    {
      name: 'delete_behavior',
      description: 'Detach (delete) a behavior from its node by behavior id.',
      inputShape: { id: z.string() },
      handler: (c, a) => c.del(`/api/behaviors/${a.id}`),
    },

    // ---- Assets, expressions, animation playback ----
    {
      name: 'list_assets',
      description:
        'List a project’s asset files. Each entry: {id, name, kind (image/model/animation/audio/video/' +
        'live2d/other), mime, url}. The `url` is a real served path (/uploads/…): use it as a scene node’s ' +
        'filePath, and reference it directly inside a feed layer’s template/css — e.g. ' +
        '`border-image: url(<url>) 30 round` or `background: url(<url>)` for image borders/backgrounds.',
      inputShape: { projectId: z.string() },
      handler: async (c, a) => {
        const rows = (await c.get(
          `/api/projects/${a.projectId}/assets`
        )) as Array<Record<string, unknown>>;
        // The folder the upload was filed in (routes/shared.ts
        // SUBFOLDER_BY_EXT, LIVE2D_SUBFOLDER) says what it is; the mime can't
        // (an FBX is stored as application/octet-stream, a BVH as text/plain).
        const FOLDER_KIND: Record<string, string> = {
          avatars: 'model',
          animations: 'animation',
          images: 'image',
          videos: 'video',
          audio: 'audio',
          live2d: 'live2d',
        };
        // stored_path: /uploads/<projectId>/<folder>/…
        const kindOf = (path: string): string =>
          FOLDER_KIND[path.split('/')[3] ?? ''] ?? 'other';
        return (Array.isArray(rows) ? rows : []).map((r) => ({
          id: r.id,
          name: r.original_name,
          mime: r.mime_type,
          kind: kindOf(String(r.stored_path ?? '')),
          url: r.stored_path,
        }));
      },
    },
    {
      name: 'view_asset',
      description:
        'SEE the image behind an asset. Returns the actual picture so you can inspect it — e.g. to choose ' +
        'a border-image-slice from how deep an ornament runs in from each edge, or to read what an image ' +
        'depicts. Pass the asset id (from list_assets, or an attachment the user added). Only image assets ' +
        'can be viewed.',
      inputShape: { assetId: z.string() },
      handler: async (c, a) => {
        const row = (await c.get(`/api/assets/${a.assetId}`)) as Record<
          string,
          unknown
        >;
        const mime = String(row.mime_type ?? '');
        if (!mime.startsWith('image/'))
          throw new Error(
            `asset ${String(a.assetId)} is not an image (mime: ${mime || 'unknown'})`
          );
        const rel = String(row.stored_path ?? '').replace(/^\/?uploads\//, '');
        if (!rel)
          throw new Error(`asset ${String(a.assetId)} has no stored file`);
        const buf = await readFile(join(process.cwd(), 'uploads', rel));
        return mediaResult(
          `Loaded image asset "${String(row.original_name)}".`,
          [{ mimeType: mime, base64: buf.toString('base64') }]
        );
      },
    },
    {
      name: 'render_feed_template',
      description:
        'Render a feed template + CSS to an image so you can SEE the result before/after applying it to a ' +
        'layer — the reliable way to check a border-image, layout, or styling actually looks right. Pass the ' +
        'htm `template`, optional `css`, and a `data` object mapping each channel field to sample values ' +
        '(e.g. {"chat":[{"text":"hi 👋"},{"text":"gg"}]}). CSS may reference image assets by their served url ' +
        '(/uploads/…). Rendered in the user’s open editor (same renderer as the live feed layer); returns a PNG. ' +
        'Use it to verify, then apply with create_compose_layer / update_compose_layer.',
      inputShape: {
        // sessionId is auto-filled for the in-app assistant; an external MCP
        // client supplies one from list_ui_sessions (the editor must be open).
        sessionId: z.string().optional(),
        template: z.string(),
        css: z.string().optional(),
        data: z.record(z.string(), z.unknown()).optional(),
        width: z.number().optional(),
        height: z.number().optional(),
        background: z.string().optional(),
      },
      handler: async (c, a) => {
        const templateErr = validateFeedTemplate(String(a.template));
        if (templateErr) throw new Error(templateErr);
        if (!a.sessionId)
          return {
            rendered: false,
            note: 'No editor session to render in. The template is valid; apply it and check it in the editor (or open the editor and retry to preview).',
          };
        try {
          const { pngBase64 } = (await c.post('/api/feed-preview', {
            sessionId: a.sessionId,
            template: String(a.template),
            css: String(a.css ?? ''),
            data: (a.data as Record<string, unknown>) ?? {},
            width: typeof a.width === 'number' ? a.width : 560,
            height: typeof a.height === 'number' ? a.height : 380,
            background:
              typeof a.background === 'string' ? a.background : '#1b1e24',
          })) as { pngBase64: string };
          return mediaResult('Rendered the feed template (see image).', [
            { mimeType: 'image/png', base64: pngBase64 },
          ]);
        } catch (e) {
          // The editor couldn't render (closed tab, timeout). Template is valid.
          return {
            rendered: false,
            note: `Couldn't render a preview (${e instanceof Error ? e.message : String(e)}). The template is valid; apply it and check it in the editor.`,
          };
        }
      },
    },
    {
      name: 'screenshot_viewport',
      description:
        'SEE the user’s 3D viewport — returns a PNG of the current scene as the editor renders it. Use it to ' +
        'verify visual changes you can’t confirm from data alone (camera framing, lighting, an avatar’s ' +
        'facing/pose, where an object sits) and to iterate: change something, screenshot, adjust. Requires the ' +
        'editor to be open (the in-app assistant’s session is used automatically).',
      inputShape: {
        // Auto-filled for the in-app assistant; an external client supplies one
        // from list_ui_sessions (the editor must be open on the Scene view).
        sessionId: z.string().optional(),
      },
      handler: async (c, a) => {
        if (!a.sessionId)
          return {
            captured: false,
            note: 'No editor session to screenshot. Ask the user to open the editor, then retry.',
          };
        try {
          const { pngBase64 } = (await c.post('/api/viewport-screenshot', {
            sessionId: a.sessionId,
          })) as { pngBase64: string };
          return mediaResult('Screenshot of the 3D viewport (see image).', [
            { mimeType: 'image/png', base64: pngBase64 },
          ]);
        } catch (e) {
          return {
            captured: false,
            note: `Couldn't screenshot the viewport (${e instanceof Error ? e.message : String(e)}). The editor may be on a non-3D tab or closed.`,
          };
        }
      },
    },
    {
      name: 'list_avatar_expressions',
      description:
        'List the VRM expression names an avatar node exposes (for blendshapes / default expressions). ' +
        '`reported` is false if the avatar has not been loaded in a viewport yet.',
      inputShape: { projectId: z.string(), nodeId: z.string() },
      handler: (c, a) =>
        c.get(`/api/projects/${a.projectId}/nodes/${a.nodeId}/expressions`),
    },
    {
      name: 'list_avatar_animations',
      description:
        'List the animation clips registered for an avatar node (id, name, label, duration). Use a ' +
        'clip name with play_animation / set_animation_queue.',
      inputShape: { projectId: z.string(), nodeId: z.string() },
      handler: (c, a) =>
        c.get(`/api/projects/${a.projectId}/nodes/${a.nodeId}/animations`),
    },
    {
      name: 'play_animation',
      description:
        'Play a single animation clip on an avatar (replaces the queue, loops the last clip). The node ' +
        'must have an api_controller behavior attached. `animation` is a clip name from ' +
        'list_avatar_animations.',
      inputShape: {
        projectId: z.string(),
        nodeId: z.string(),
        animation: z.string(),
      },
      handler: (c, a) =>
        c.put(
          `/api/projects/${a.projectId}/nodes/${a.nodeId}/api-controller/animation`,
          { animation: a.animation }
        ),
    },
    {
      name: 'set_animation_queue',
      description:
        'Set an ordered animation queue on an avatar (api_controller behavior required). loopMode: ' +
        '"none" (play once), "last" (hold final clip), or "queue" (loop the whole list).',
      inputShape: {
        projectId: z.string(),
        nodeId: z.string(),
        queue: z.array(z.object({ animation: z.string() })),
        loopMode: z.enum(['none', 'last', 'queue']).optional(),
      },
      handler: (c, a) => {
        const { projectId, nodeId, ...body } = a;
        return c.put(
          `/api/projects/${projectId}/nodes/${nodeId}/api-controller/animation-queue`,
          body
        );
      },
    },
    {
      name: 'set_blendshapes',
      description:
        'Apply blendshapes to an avatar (api_controller behavior required). Pass EITHER preset (a single ' +
        'expression name at weight 1) OR blendshapes (a map of expression name → weight 0..1). Names ' +
        'come from list_avatar_expressions.',
      inputShape: {
        projectId: z.string(),
        nodeId: z.string(),
        preset: z.string().optional(),
        blendshapes: z.record(z.string(), z.number()).optional(),
      },
      handler: (c, a) => {
        const { projectId, nodeId, preset, blendshapes } = a;
        const body = preset != null ? { preset } : { blendshapes };
        return c.put(
          `/api/projects/${projectId}/nodes/${nodeId}/api-controller/blendshapes`,
          body
        );
      },
    },
    {
      name: 'clear_blendshapes',
      description:
        'Clear all active api_controller blendshape weights on an avatar.',
      inputShape: { projectId: z.string(), nodeId: z.string() },
      handler: (c, a) =>
        c.del(
          `/api/projects/${a.projectId}/nodes/${a.nodeId}/api-controller/blendshapes`
        ),
    },

    // ---- Camera effects (post-processing) ----
    {
      name: 'list_camera_effect_kinds',
      description:
        'List the post-processing effect kinds that can be added to a camera node. Each entry has ' +
        '{kind, label, description, defaultConfig} — kinds are prefixed "fx_" (e.g. fx_bloom, ' +
        'fx_vignette, fx_depth_of_field, fx_glitch). Copy defaultConfig and override fields when ' +
        'calling add_camera_effect / update_camera_effect.',
      inputShape: {},
      handler: async () => CAMERA_EFFECT_KINDS,
    },
    {
      name: 'list_camera_effects',
      description:
        'List the post-processing effects currently on a camera node, in application order.',
      inputShape: { nodeId: z.string() },
      handler: (c, a) => c.get(`/api/scene-nodes/${a.nodeId}/effects`),
    },
    {
      name: 'add_camera_effect',
      description:
        'Add a post-processing effect to a camera node. `kind` must be an "fx_" kind from ' +
        'list_camera_effect_kinds; `config` should follow that kind’s defaultConfig (opaque per-kind ' +
        'blob, not validated here). Effects apply in the order they are added.',
      inputShape: {
        nodeId: z.string(),
        kind: z.string(),
        config: z.object({}).passthrough().optional(),
        enabled: z.boolean().optional(),
      },
      handler: (c, a) => {
        const { nodeId, ...body } = a;
        return c.post(`/api/scene-nodes/${nodeId}/effects`, body);
      },
    },
    {
      name: 'update_camera_effect',
      description:
        'Update a camera effect’s enabled flag and/or config. config REPLACES the stored config — send ' +
        'the complete object.',
      inputShape: {
        id: z.string(),
        enabled: z.boolean().optional(),
        config: z.object({}).passthrough().optional(),
      },
      handler: (c, a) => {
        const { id, ...body } = a;
        return c.put(`/api/camera-effects/${id}`, body);
      },
    },
    {
      name: 'delete_camera_effect',
      description: 'Remove a camera effect by id.',
      inputShape: { id: z.string() },
      handler: (c, a) => c.del(`/api/camera-effects/${a.id}`),
    },

    // ---- Overlive (Twitch / StreamElements) accounts — read-only ----
    {
      name: 'list_overlive_accounts',
      description:
        'List the project’s connected streaming accounts (Twitch / StreamElements): {id, platform, label, ' +
        'status, isDefault}. Use an account id when wiring a chat/event feed. You cannot CONNECT one ' +
        '(OAuth is user-only) — if none are connected, open Settings → Accounts (ui_open_window ' +
        'window:"accounts") and ask the user to connect.',
      inputShape: { projectId: z.string() },
      // Exactly the fields the description promises. Tool results land in the
      // LLM prompt, so nothing credential-shaped may pass through here even if
      // the REST view grows a field.
      handler: async (c, a) => {
        const rows = (await c.get(
          `/api/projects/${a.projectId}/overlive-accounts`
        )) as Record<string, unknown>[];
        return rows.map(({ id, platform, label, status, isDefault }) => ({
          id,
          platform,
          label,
          status,
          isDefault,
        }));
      },
    },

    // ---- UI control (drive the user's editor; needs a sessionId) ----
    {
      name: 'list_ui_sessions',
      description:
        'List the active editor sessions (open browser tabs) that ui_* tools can drive. Returns ' +
        '{sessionId, projectId, connectedAt}. The in-app assistant is told its own sessionId — use that ' +
        'one; external clients pick the session for the project they want to drive.',
      inputShape: {},
      handler: (c) => c.get('/api/ui-sessions'),
    },
    {
      name: 'list_ui_controls',
      description:
        'List the real "vs-" control handles (grouped by area: topbar, uploads, assets, scene, compose, ' +
        'clips, presets, tabs) for ui_highlight_control. Omit `area` for all. Use this to get the exact ' +
        'handle rather than guessing.',
      inputShape: { area: z.string().optional() },
      handler: async (_c, a) =>
        a.area
          ? { [String(a.area)]: UI_CONTROLS[String(a.area)] ?? [] }
          : UI_CONTROLS,
    },
    {
      name: 'ui_select_entity',
      description:
        'Select an entity in the user’s editor so its properties open and it is highlighted. ' +
        'entityKind: "scene_node" (Scene tab), "compose_layer" or "compose_scene" (Compose tab), ' +
        '"scene" (the 3D scene), or "behavior" (a behavior by its id). Helpful to show the user what ' +
        'you just created or are talking about. For a camera effect use ui_select_camera_effect. ' +
        'To select several scene nodes or several compose layers at once, pass `ids` (one kind; the ' +
        'last one is shown in Properties) instead of `id`.',
      inputShape: {
        sessionId: z.string(),
        entityKind: z.enum([
          'scene_node',
          'compose_layer',
          'compose_scene',
          'scene',
          'behavior',
        ]),
        id: z.string().optional(),
        ids: z.array(z.string()).optional(),
      },
      handler: (c, a) => {
        const ids = Array.isArray(a.ids) ? (a.ids as string[]) : undefined;
        if (!a.id && !ids?.length)
          throw new Error('ui_select_entity needs `id` or `ids`');
        if (
          ids &&
          ids.length > 1 &&
          a.entityKind !== 'scene_node' &&
          a.entityKind !== 'compose_layer'
        )
          throw new Error(
            'several ids are only for scene_node or compose_layer'
          );
        return c.post('/api/ui-actions', {
          sessionId: a.sessionId,
          action: {
            type: 'select_entity',
            entityKind: a.entityKind,
            id: a.id ?? ids![ids!.length - 1],
            ...(ids ? { ids } : {}),
          },
        });
      },
    },
    {
      name: 'ui_select_camera_effect',
      description:
        'Select a camera effect on a node so the Properties panel opens its controls (a camera effect ' +
        'is addressed by its node id + fx_ kind, e.g. nodeId + "fx_bloom").',
      inputShape: {
        sessionId: z.string(),
        nodeId: z.string(),
        kind: z.string(),
      },
      handler: (c, a) =>
        c.post('/api/ui-actions', {
          sessionId: a.sessionId,
          action: { type: 'select_effect', nodeId: a.nodeId, kind: a.kind },
        }),
    },
    {
      name: 'ui_open_logic_graph',
      description:
        'Open a logic (signal) graph in the visual graph editor in the user’s editor, so they can see ' +
        'the nodes/edges you built. Pass the logic id (from create_project_logic / list_project_logic).',
      inputShape: { sessionId: z.string(), logicId: z.string() },
      handler: (c, a) =>
        c.post('/api/ui-actions', {
          sessionId: a.sessionId,
          action: { type: 'open_logic', id: a.logicId },
        }),
    },
    {
      name: 'ui_open_panel',
      description:
        'Open a dock panel in the user’s editor. dock "left" tab is one of scene|compose|graphs; dock ' +
        '"bottom" tab is one of create|models|animations|images|videos|audio|components|effects|clips|' +
        'presets (the bottom tab also pulses to draw the eye). Use this to take the user to the right place ' +
        '(e.g. the Timeline = bottom "clips", the Preset library = bottom "presets").',
      inputShape: {
        sessionId: z.string(),
        dock: z.enum(['left', 'bottom']),
        tab: z.string(),
      },
      handler: (c, a) =>
        c.post('/api/ui-actions', {
          sessionId: a.sessionId,
          action: { type: 'open_panel', dock: a.dock, tab: a.tab },
        }),
    },
    {
      name: 'ui_open_help',
      description:
        'Open the in-app help window in the user’s editor to a topic (and optional section anchor), e.g. ' +
        'topic "camera-effects", "compose", "track-clips". Use when the user asks how something works.',
      inputShape: {
        sessionId: z.string(),
        topic: z.string(),
        anchor: z.string().optional(),
      },
      handler: (c, a) =>
        c.post('/api/ui-actions', {
          sessionId: a.sessionId,
          action: {
            type: 'open_help',
            topic: a.topic,
            anchor: a.anchor ?? null,
          },
        }),
    },
    {
      name: 'ui_open_window',
      description:
        'Open or close a window in the user’s editor. window is one of: "assistant" (this chat), ' +
        '"video" (Settings window, Video tab: how output pages render, e.g. slowing scenes that ' +
        'are not on air), "audio" (Settings window, Audio tab: which page plays the project’s sound), ' +
        '"accounts" (Settings window, Accounts tab: Twitch/StreamElements accounts — where the user ' +
        'connects an account via OAuth, which you cannot do yourself), "media" (mic/camera input ' +
        'window; opens even while its top-bar button is hidden), "connections" (the Multiplayer window: pair and connect with other servers), ' +
        '"update" (Settings window, Updates ' +
        'tab), or "plugins" (Settings window, Plugins tab: install / manage plugins — installing is ' +
        'the user’s decision). `open` true/false (default true).',
      inputShape: {
        sessionId: z.string(),
        window: z.enum([
          'assistant',
          'video',
          'audio',
          'accounts',
          'media',
          'connections',
          'update',
          'plugins',
        ]),
        open: z.boolean().optional(),
      },
      handler: (c, a) =>
        c.post('/api/ui-actions', {
          sessionId: a.sessionId,
          action: {
            type: 'open_window',
            window: a.window,
            open: a.open !== false,
          },
        }),
    },
    {
      name: 'ui_highlight_control',
      description:
        'Scroll to and pulse-highlight a UI control in the user’s editor by its "vs-" handle. Only REAL ' +
        'handles work — a made-up one silently highlights nothing, so call list_ui_controls to get the ' +
        'exact handle instead of guessing. If none fits, use ui_open_panel to take the user to the right ' +
        'area instead. Handle may be given with or without the leading "vs-". vs-topbar-media only shows ' +
        'while the project has an enabled lipsync_processor or mediapipe_tracker behavior (or capture runs); ' +
        'when it is hidden, highlighting it opens the Media window instead.',
      inputShape: { sessionId: z.string(), handle: z.string() },
      handler: (c, a) =>
        c.post('/api/ui-actions', {
          sessionId: a.sessionId,
          action: { type: 'highlight_control', handle: a.handle },
        }),
    },
  ];
}
