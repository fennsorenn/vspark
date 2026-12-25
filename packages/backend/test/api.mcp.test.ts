import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Server } from 'http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { makeTestApp } from './helpers/testApp.js';
import { VsparkClient } from '../src/mcp/client.js';
import { createMcpServer } from '../src/mcp/server.js';
import { TOOL_GROUPS } from '../src/assistant/agent.js';

/**
 * Exercises the MCP tool layer end-to-end against a real backend: the tools
 * call the REST API over loopback, driven through an in-memory MCP client (the
 * same path the in-app assistant uses).
 */
describe('MCP server', () => {
  let app: Express;
  let httpServer: Server;
  let baseUrl: string;
  let mcp: Client;

  const text = (r: { content: { type: string; text?: string }[] }) =>
    r.content.map((c) => c.text ?? '').join('\n');

  beforeEach(async () => {
    ({ app } = await makeTestApp({ mesh: true }));
    await new Promise<void>((resolve) => {
      httpServer = app.listen(0, resolve);
    });
    const addr = httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;

    const server = createMcpServer(new VsparkClient({ baseUrl }));
    const [ct, st] = InMemoryTransport.createLinkedPair();
    mcp = new Client({ name: 'test', version: '0' });
    await Promise.all([server.connect(st), mcp.connect(ct)]);
  });

  afterEach(async () => {
    await mcp.close().catch(() => {});
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  it('annotates every tool: reads read-only, removals/overwrites destructive', async () => {
    const { tools } = await mcp.listTools();
    const ann = new Map(tools.map((t) => [t.name, t.annotations]));
    for (const [name, a] of ann) {
      expect(a?.openWorldHint, name).toBe(false);
      if (/^(list|get|lookup)_/.test(name))
        expect(a?.readOnlyHint, name).toBe(true);
      if (/^(delete|clear|update|set)_/.test(name)) {
        expect(a?.readOnlyHint, name).toBe(false);
        expect(a?.destructiveHint, name).toBe(true);
      }
    }
    expect(ann.get('create_scene_node')?.destructiveHint).toBe(false);
    expect(ann.get('ui_open_panel')?.destructiveHint).toBe(false);
    expect(ann.get('delete_scene_node')?.destructiveHint).toBe(true);
    expect(ann.get('screenshot_viewport')?.readOnlyHint).toBe(true);
  });

  it('exposes the full tool catalog', async () => {
    const { tools } = await mcp.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain('create_scene_node');
    expect(names).toContain('create_compose_layer');
    expect(names).toContain('set_logic_descriptor');
    expect(names).toContain('lookup_node_kind');
    expect(names).toContain('delete_compose_layer');
    expect(names).toContain('delete_logic');
    expect(names).toContain('list_presets');
    expect(names).toContain('instantiate_preset');
    expect(names).toContain('create_track_clip');
    expect(names).toContain('add_track_clip_lane');
    expect(names).toContain('set_track_clip_keyframes');
    expect(names).toContain('control_track_clip');
    expect(names).toContain('lookup_param_paths');
    expect(names).toContain('list_behavior_kinds');
    expect(names).toContain('attach_behavior');
    expect(names).toContain('play_animation');
    expect(names).toContain('set_blendshapes');
    expect(names).toContain('list_assets');
    expect(names).toContain('list_camera_effect_kinds');
    expect(names).toContain('add_camera_effect');
    expect(names).toContain('list_ui_sessions');
    expect(names).toContain('ui_select_entity');
    expect(names).toContain('ui_highlight_control');
    expect(names).toContain('ui_open_panel');
    expect(names).toContain('list_overlive_accounts');
    expect(names).toContain('ui_select_camera_effect');
    expect(names).toContain('ui_open_logic_graph');
    expect(names).toContain('lookup_component_schema');
    expect(names).toContain('list_ui_controls');
    expect(names).toContain('update_logic');
    expect(tools.length).toBeGreaterThanOrEqual(60);
  });

  it('lazy-load tool groups reference only real, non-core action tools', async () => {
    const { tools } = await mcp.listTools();
    const names = new Set(tools.map((t) => t.name));
    const grouped = Object.values(TOOL_GROUPS).flat();
    // no name appears in two groups
    expect(new Set(grouped).size).toBe(grouped.length);
    for (const name of grouped) {
      expect(names.has(name)).toBe(true); // exists in the catalog
      // groups hold only mutation tools — never always-on core families
      expect(name).not.toMatch(/^(list_|lookup_|get_|ui_)/);
    }
  });

  it('creates and reads back a scene node through tools', async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const scene = (
      await request(app)
        .post(`/api/projects/${proj.id}/scenes`)
        .send({ name: 'Main' })
    ).body.data;

    const created = (await mcp.callTool({
      name: 'create_scene_node',
      arguments: {
        sceneId: scene.id,
        name: 'Hero',
        kind: 'avatar',
        components: { transform: { type: 'transform', x: 2, y: 0, z: 0 } },
      },
    })) as { content: { type: string; text?: string }[] };
    expect(text(created)).toContain('"id"');

    const listed = (await mcp.callTool({
      name: 'list_scene_nodes',
      arguments: { sceneId: scene.id },
    })) as { content: { type: string; text?: string }[] };
    expect(text(listed)).toContain('Hero');
  });

  it('list_assets names each kind by where it was filed (audit 2026-12-22)', async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const up = (name: string, mimeType: string) =>
      request(app)
        .post(`/api/projects/${proj.id}/assets`)
        .send({ name, mimeType, data: Buffer.from('x').toString('base64') });
    await up('walk.fbx', 'application/octet-stream');
    await up('idle.bvh', 'text/plain');
    await up('hero.vrm', 'model/gltf-binary');
    await up('pic.png', 'image/png');
    const r = (await mcp.callTool({
      name: 'list_assets',
      arguments: { projectId: proj.id },
    })) as { content: { type: string; text?: string }[] };
    const rows = JSON.parse(text(r)) as { name: string; kind: string }[];
    const kind = Object.fromEntries(rows.map((x) => [x.name, x.kind]));
    expect(kind).toEqual({
      'walk.fbx': 'animation',
      'idle.bvh': 'animation',
      'hero.vrm': 'model',
      'pic.png': 'image',
    });
  });

  it('teaches rotations in radians (audit 2026-12-22)', async () => {
    const r = (await mcp.callTool({
      name: 'lookup_component_schema',
      arguments: { component: 'transform' },
    })) as { content: { type: string; text?: string }[] };
    expect(text(r)).toContain('RADIANS');
    expect(text(r)).not.toMatch(/\(deg\)/);
  });

  it('bootstraps a project from nothing (create_project)', async () => {
    // Every other tool is project-scoped, so without this an MCP-only client
    // (e.g. the stdio bin in Claude Desktop) hits a dead end on a fresh install.
    const created = (await mcp.callTool({
      name: 'create_project',
      arguments: { name: 'Bootstrapped' },
    })) as { content: { type: string; text?: string }[] };
    expect(text(created)).toContain('"id"');

    const listed = (await mcp.callTool({
      name: 'list_projects',
      arguments: {},
    })) as { content: { type: string; text?: string }[] };
    expect(text(listed)).toContain('Bootstrapped');
  });

  it('rejects an undeclared argument instead of silently dropping it', async () => {
    // The SDK strips unknown keys from a permissive shape, so a guessed
    // parameter name used to look like a working call returning odd results.
    // `.strict()` names the offending key so the caller can correct it.
    const res = (await mcp.callTool({
      name: 'list_node_kinds',
      arguments: { search: 'clock' }, // the real parameter is `tag`
    })) as { isError?: boolean; content: { type: string; text?: string }[] };
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('search');
  });

  it('warns about mistyped component fields but still writes', async () => {
    // `components` is a free-form blob by design, so this must NOT reject —
    // it only tells the caller what looks wrong, which is the difference
    // between a recoverable mistake and silent corruption.
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const scene = (
      await request(app)
        .post(`/api/projects/${proj.id}/scenes`)
        .send({ name: 'Main' })
    ).body.data;

    const bad = (await mcp.callTool({
      name: 'create_scene_node',
      arguments: {
        sceneId: scene.id,
        name: 'Bogus',
        kind: 'light',
        components: {
          light: { lightType: 'directonal', brightness: 'very' },
        },
      },
    })) as { isError?: boolean; content: { type: string; text?: string }[] };

    expect(bad.isError).toBeFalsy(); // written, not rejected
    expect(text(bad)).toContain('_warnings');
    expect(text(bad)).toContain('brightness'); // unknown field named
    expect(text(bad)).toContain('directonal'); // bad enum value named

    // A correct component must produce no warnings at all — including fields
    // that are valid but were previously absent from the schema table.
    const good = (await mcp.callTool({
      name: 'create_scene_node',
      arguments: {
        sceneId: scene.id,
        name: 'Good',
        kind: 'light',
        components: {
          light: { type: 'light', lightType: 'directional', castShadow: true },
        },
      },
    })) as { content: { type: string; text?: string }[] };
    expect(text(good)).not.toContain('_warnings');
  });

  it('knows every transform field the renderer reads', async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const scene = (
      await request(app)
        .post(`/api/projects/${proj.id}/scenes`)
        .send({ name: 'Main' })
    ).body.data;
    const res = (await mcp.callTool({
      name: 'create_scene_node',
      arguments: {
        sceneId: scene.id,
        name: 'Box',
        kind: 'prop',
        components: {
          transform: {
            type: 'transform',
            x: 1,
            sy: 2,
            opacity: 0.5,
            castShadow: false,
            receiveShadow: false,
          },
        },
      },
    })) as { content: { type: string; text?: string }[] };
    expect(text(res)).not.toContain('_warnings');
  });

  it('reports a tool error without throwing the protocol', async () => {
    const res = (await mcp.callTool({
      name: 'create_scene_node',
      arguments: { sceneId: 'does-not-exist', name: 'X', kind: 'avatar' },
    })) as { isError?: boolean; content: { type: string; text?: string }[] };
    expect(res.isError).toBe(true);
    expect(text(res).toLowerCase()).toContain('error');
  });

  it('ui_select_entity needs an id, and several ids only for nodes or layers', async () => {
    const none = (await mcp.callTool({
      name: 'ui_select_entity',
      arguments: { sessionId: 's', entityKind: 'scene_node' },
    })) as { isError?: boolean; content: { type: string; text?: string }[] };
    expect(none.isError).toBe(true);
    expect(text(none)).toContain('`id` or `ids`');
    const scenes = (await mcp.callTool({
      name: 'ui_select_entity',
      arguments: { sessionId: 's', entityKind: 'scene', ids: ['a', 'b'] },
    })) as { isError?: boolean; content: { type: string; text?: string }[] };
    expect(scenes.isError).toBe(true);
    expect(text(scenes)).toContain('scene_node or compose_layer');
  });

  it('wires a logic graph via the two-step create + set descriptor', async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const created = JSON.parse(
      text(
        (await mcp.callTool({
          name: 'create_project_logic',
          arguments: { projectId: proj.id, name: 'L1' },
        })) as { content: { type: string; text?: string }[] }
      )
    ) as { id: string };

    await mcp.callTool({
      name: 'set_logic_descriptor',
      arguments: {
        id: created.id,
        descriptor: {
          id: 'g1',
          label: 'L1',
          readonly: false,
          nodes: [
            { id: 'clk', kind: 'clock', position: { x: 0, y: 0 } },
            { id: 'rnd', kind: 'random', position: { x: 200, y: 0 } },
          ],
          edges: [
            {
              fromNodeId: 'clk',
              fromPort: 'tick',
              toNodeId: 'rnd',
              toPort: 'fire',
            },
          ],
        },
      },
    });

    const got = JSON.parse(
      text(
        (await mcp.callTool({
          name: 'get_logic',
          arguments: { id: created.id },
        })) as { content: { type: string; text?: string }[] }
      )
    ) as { descriptor: { nodes: unknown[]; edges: unknown[] } };
    expect(got.descriptor.nodes).toHaveLength(2);
    expect(got.descriptor.edges).toHaveLength(1);

    // Storage keys nodes/edges by id; the MCP reads back the list form it was
    // written in, from the list tool as well as get_logic.
    const listed = JSON.parse(
      text(
        (await mcp.callTool({
          name: 'list_project_logic',
          arguments: { projectId: proj.id },
        })) as { content: { type: string; text?: string }[] }
      )
    ) as { id: string; descriptor: { nodes: unknown[]; edges: unknown[] } }[];
    const row = listed.find((l) => l.id === created.id);
    expect(row?.descriptor.nodes).toHaveLength(2);
    expect(row?.descriptor.edges).toEqual([
      { fromNodeId: 'clk', fromPort: 'tick', toNodeId: 'rnd', toPort: 'fire' },
    ]);
  });

  // A 1x1 transparent PNG.
  const PNG_1x1 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  it('view_asset returns the image as MCP image content', async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const asset = (
      await request(app)
        .post(`/api/projects/${proj.id}/assets`)
        .send({ name: 'pic.png', mimeType: 'image/png', data: PNG_1x1 })
    ).body.data;

    const res = (await mcp.callTool({
      name: 'view_asset',
      arguments: { assetId: asset.id },
    })) as { content: { type: string; data?: string; mimeType?: string }[] };
    const img = res.content.find((c) => c.type === 'image');
    expect(img).toBeTruthy();
    expect(img?.mimeType).toBe('image/png');
    expect((img?.data ?? '').length).toBeGreaterThan(20);
  });

  it('view_asset errors on a non-image asset', async () => {
    const proj = (await request(app).post('/api/projects').send({ name: 'P' }))
      .body.data;
    const asset = (
      await request(app)
        .post(`/api/projects/${proj.id}/assets`)
        .send({ name: 'a.mp3', mimeType: 'audio/mpeg', data: PNG_1x1 })
    ).body.data;
    const res = (await mcp.callTool({
      name: 'view_asset',
      arguments: { assetId: asset.id },
    })) as { isError?: boolean; content: { type: string; text?: string }[] };
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/not an image/);
  });

  it('render_feed_template degrades gracefully with no editor session', async () => {
    // Rendering happens in a connected editor; with none, it returns a note
    // (not an error) so the agent can proceed. (The editor round-trip itself is
    // covered by the ws feed-preview tests.)
    const res = (await mcp.callTool({
      name: 'render_feed_template',
      arguments: {
        template:
          '<div class="chat">${chat.map((m) => html`<div class="msg">${m.text}</div>`)}</div>',
        css: '.msg{border:2px solid #555;padding:4px}',
        data: { chat: [{ text: 'hi' }, { text: 'gg' }] },
        width: 200,
        height: 120,
      },
    })) as { isError?: boolean; content: { type: string; text?: string }[] };
    expect(res.isError).toBeFalsy();
    expect(text(res)).toMatch(/editor session|apply it/i);
  });

  it('screenshot_viewport degrades gracefully with no editor session', async () => {
    const res = (await mcp.callTool({
      name: 'screenshot_viewport',
      arguments: {},
    })) as { isError?: boolean; content: { type: string; text?: string }[] };
    expect(res.isError).toBeFalsy();
    expect(text(res)).toMatch(/editor/i);
  });

  it('render_feed_template rejects a syntactically broken template', async () => {
    const res = (await mcp.callTool({
      name: 'render_feed_template',
      arguments: { template: '<div>${chat', data: {} },
    })) as { isError?: boolean; content: { type: string; text?: string }[] };
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/Template syntax error/);
  });
});

describe('assistant config API', () => {
  let app: Express;
  beforeEach(async () => {
    // Isolate config.json to a throwaway path so tests don't write into the repo.
    process.env.VSPARK_CONFIG_PATH = `/tmp/vspark-test-config-${Date.now()}-${Math.random().toString(36).slice(2)}.json`;
    ({ app } = await makeTestApp());
  });
  afterEach(() => {
    delete process.env.VSPARK_CONFIG_PATH;
  });

  it('never leaks the api key and redacts to hasApiKey', async () => {
    await request(app)
      .put('/api/assistant-config')
      .send({
        enabled: true,
        baseUrl: 'http://x',
        model: 'm',
        apiKey: 'secret',
      })
      .expect(200);
    const res = await request(app).get('/api/config').expect(200);
    expect(res.body.data.assistant.hasApiKey).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });

  it('keeps the existing key when apiKey is omitted on update', async () => {
    await request(app)
      .put('/api/assistant-config')
      .send({ baseUrl: 'http://x', model: 'm', apiKey: 'secret' });
    const res = await request(app)
      .put('/api/assistant-config')
      .send({ model: 'm2' })
      .expect(200);
    expect(res.body.data.hasApiKey).toBe(true);
    expect(res.body.data.model).toBe('m2');
  });

  it('sets, keeps and clears maxTokens', async () => {
    let res = await request(app)
      .put('/api/assistant-config')
      .send({ baseUrl: 'http://x', maxTokens: 4096 })
      .expect(200);
    expect(res.body.data.maxTokens).toBe(4096);
    // Omitted or invalid → unchanged.
    res = await request(app)
      .put('/api/assistant-config')
      .send({ model: 'm2', maxTokens: -5 })
      .expect(200);
    expect(res.body.data.maxTokens).toBe(4096);
    // null → back to the client default (absent).
    res = await request(app)
      .put('/api/assistant-config')
      .send({ maxTokens: null })
      .expect(200);
    expect(res.body.data.maxTokens).toBeUndefined();
  });

  it('resolves the endpoint from generic env, with legacy fallback', async () => {
    const { resolveAssistantConfig } = await import('../src/routes/config.js');
    const saved = {
      a: process.env.ASSISTANT_BASE_URL,
      b: process.env.VLLM_HOST,
    };
    try {
      delete process.env.ASSISTANT_BASE_URL;
      delete process.env.VLLM_HOST;
      // no endpoint anywhere → disabled (frontend hides the AI surface)
      expect((await resolveAssistantConfig()).enabled).toBe(false);
      // legacy var still works
      process.env.VLLM_HOST = 'http://legacy/v1';
      expect((await resolveAssistantConfig()).baseUrl).toBe('http://legacy/v1');
      // generic var takes precedence
      process.env.ASSISTANT_BASE_URL = 'http://generic/v1';
      const c = await resolveAssistantConfig();
      expect(c.baseUrl).toBe('http://generic/v1');
      expect(c.enabled).toBe(true);
    } finally {
      if (saved.a === undefined) delete process.env.ASSISTANT_BASE_URL;
      else process.env.ASSISTANT_BASE_URL = saved.a;
      if (saved.b === undefined) delete process.env.VLLM_HOST;
      else process.env.VLLM_HOST = saved.b;
    }
  });
});
