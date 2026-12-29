/** App configuration, update status and assistant settings.
 *  Re-exported from `types.ts`. */

export type UpdateChannel = 'stable' | 'recent' | 'experimental';

export interface UpdateStatus {
  updateAvailable: boolean;
  downloadReady: boolean;
  /** Bytes downloaded so far while a download is in progress (else null). */
  downloadedBytes: number | null;
  /** Total bytes to download, from Content-Length (null if unknown). */
  totalBytes: number | null;
  currentVersion: string;
  latestVersion: string | null;
  releaseNotes: string | null;
  channel: UpdateChannel;
}

/** In-app assistant (agent) configuration. Points at any OpenAI-compatible
 *  chat endpoint (vLLM, Ollama, OpenAI, …). Persisted in config.json; the
 *  apiKey is redacted when read back over the API. */
export interface AssistantConfig {
  enabled: boolean;
  baseUrl: string;
  /** Bearer token for the LLM endpoint. Optional for keyless local servers. */
  apiKey: string;
  model: string;
  /** Completion budget per LLM call (`max_tokens`). Unset → the client default
   *  (1024). Raise it for models that think or summarize large reads. */
  maxTokens?: number;
}

export interface AppConfig {
  channel: UpdateChannel;
  /**
   * Whether the user has acknowledged the Live2D Cubism SDK license. The
   * proprietary Cubism Core is fetched at runtime (never bundled) only after
   * this opt-in. See dev-notes/plans/live2d-integration.md.
   */
  live2dLicenseAccepted?: boolean;
  assistant?: AssistantConfig;
  /** Plugin settings (see dev-notes/plans/plugin-system.md). */
  plugins?: PluginsConfig;
}

export interface PluginsConfig {
  /** Absolute paths of unpacked plugin folders (a built `dist/`) loaded
   *  without installing — for plugin development. */
  dev?: string[];
  /** Per-plugin settings, by plugin id (the plugin's `ctx.config`). */
  settings?: Record<string, Record<string, unknown>>;
  /** Registries the Plugins window lists (default: the official one). A
   *  registry that is not `trusted` is listed but cannot be installed from. */
  registries?: { url: string; trusted: boolean }[];
}

/** An editor element the user attached to an assistant message via the attach
 *  picker, so the agent can resolve "this/that" references to a concrete id. */
export interface AssistantAttachment {
  kind: 'asset' | 'scene_node' | 'compose_layer';
  id: string;
  name: string;
  /** For assets: the served /uploads URL (usable in feed CSS / as filePath). */
  url?: string;
}

/** Shape of the assistant config exposed over the API — apiKey replaced by a
 *  boolean so the secret never leaves the backend. */
export interface AssistantConfigPublic {
  enabled: boolean;
  baseUrl: string;
  hasApiKey: boolean;
  model: string;
  maxTokens?: number;
}
