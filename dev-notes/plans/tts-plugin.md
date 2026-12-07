# Plan: TTS plugin (+ generic host hooks)

> **Status:** host hooks (phase 1, steps 1–6 + SDK 0.2.2) **done** on
> `feature/plugin-audio-hooks`; the plugin itself (steps 7–12) is **implemented** in the
> separate local-only repo `vspark_tts` (not yet on GitHub, SDK 0.2.2 not yet on npm).

## Progress

- **Done (host, 2026-12-07)** — commits `bcb4c418` (hook 1: `ctx.media`, `ctx.dataDir`,
  transient audio), `4679f2a1` (hooks 2–3: `api_key` providers, account pickers with the
  Accounts setup link), `9758c0df` (node cards list a plugin provider's accounts),
  `666a8896` (hooks 4–6: composite extensions, alert `show_sequencer` with readiness
  timeout and overrun policy), `137e8371` (`@vspark/plugin-sdk` 0.2.2 typings +
  changelog; plugins gate on `"vspark": ">=0.17.0"`). Where it landed:
  [plugins.md](../modules/plugins.md) (`ctx.media`, `dataDir`, accounts, SDK),
  [media.md](../modules/media.md#media-one-shots) (transient audio, stop cues),
  [composites.md](../modules/composites.md#composite-extensions) (extensions, show
  sequencer). Deviations from the approach text below, as built: hook 2 uses one
  `fields` list with per-field `secret` / `required` and a `verify(values)` check
  (not `secretFields` / `test`); hooks 5–6 are one host node (`show_sequencer`) speaking
  a claim / ready / done / stop protocol rather than a "busy for N seconds" report; the
  engine change listed under *Files in scope* was not needed — unknown kinds were
  already inert `MissingNode`s ([signal-graph.md](../modules/signal-graph.md)).
- **Done (plugin, 2026-12-07)** — repo `/home/fennsorenn/projects/vspark_tts`, commit
  `7f8d60c` on `main`. Plugin id `tts`, v0.1.0, `apiVersion` 2, `"vspark": ">=0.17.0"`.
  - **Repo state:** local only, no GitHub remote yet — creating one needs the user's
    approval. It depends on `@vspark/plugin-sdk` 0.2.2 through a `link:` to this
    worktree until 0.2.2 is published to npm; its CI fails until then.
  - **Contents:** Logic nodes `tts_speak`, `tts_control`, `tts_alert`; sink steps
    `tts_speak`, `tts_control`; presets `!tts` and `!skiptts`; composite extension
    `tts_alert` on the built-in alert; `api_key` account providers `tts:openai` and
    `tts:elevenlabs`.
  - **Local voices:** sherpa-onnx 2.0.3 wasm + espeak-ng 1.0.2 wasm (GPL-3), downloaded
    at runtime and hash-pinned, running in a worker thread. Engines: Piper (sherpa
    conversions `csukuangfj/vits-piper-*`) and Kokoro v1.0 int8, plus community Hugging
    Face voices.
  - **Queue:** modes `queue` / `overlap` / `interrupt` / `interrupt_clear`, named
    channels (default `main`).
  - **Verified:** 45 plugin unit tests pass. Synthesis smoke test: Piper ~0.3 s per
    second of audio, Kokoro ~2–3 s per second of audio on one wasm thread. Integration
    run through a booted host backend: a `tts_speak` node emitted `started`
    (`duration` ≈ 2.15 s), then `finished`.
  - **Not verified:** audible playback in a real browser viewer or OBS browser source.
    *Update 2026-12-07 (`feature/mesh-blobs`):* a real Chromium viewer tab played a TTS
    cue on a booted stack (warm trigger→play 317 ms); an OBS browser source is still
    not verified.
- **Resolved on `feature/mesh-blobs` (pending merge)** — see
  [mesh-blobs.md](./mesh-blobs.md#outcome-2026-12-07). TTS audio is a mesh blob
  referenced by the cue; `GET /api/media/transient/<id>` is removed; `ctx.media`
  is unchanged for plugins. Remote viewers (peers that mount the author's shared
  scenes) can now hear the cues when the author switches on "share sounds" for that
  collab link (off by default). Verified in a real Chromium viewer tab (blob: URL, no
  HTTP audio request); not verified across two real servers.
  The original issue, as recorded (corrected 2026-12-07; the earlier note here said
  remote viewers could not *fetch* the audio, which misplaced the problem):
  - **[observed]** `sound_cue` is granted read only to the server's own tabs
    (`mesh/runtime.ts`), so other servers never receive a cue at all — the audio URL
    is not the limiting factor for them.
  - **[observed]** the audio bytes are served over an HTTP side route
    (`GET /api/media/transient/<id>`), not over the mesh. That is the violation of
    principle 7 (bytes travel through the mesh).
  - Being addressed by mesh-blobs.md: TTS audio moves onto the W5 core blob store
    (the HTTP route is removed), and an optional per-collab-link switch (off by
    default, **[decided]** user 2026-12-07) lets an author's sound cues reach peers
    that mount its shared scenes.

> Branches: host — `feature/plugin-audio-hooks` (this repo; branched from `dev` after
> `feature/action-triggers-steps` was merged — decided, user 2026-12-07);
> plugin — new repo `vspark_tts`, started from `vspark_plugin_template`.
> This plan is the seed context for a worker. It is a starting point, not an airtight
> spec — the worker is interactive and may ask to refine it.

## Goal

A vspark plugin that speaks text with a selectable TTS provider — typically to voice
chatters' messages, not the streamer. Usable from a Logic node, an Action step, and an
optional TTS section on alert composites. The host gains only **generic** plugin
extension points; nothing in base vspark knows about TTS.

## Constraints

- **[decided]** (user, 2026-12-06) No TTS-specific code in base vspark. Where the plugin
  cannot do something on its own, add a generic hook to the host (plugin SDK, composites).
- **[decided]** (user, 2026-12-06) Three providers in v1: OpenAI-compatible
  `POST /v1/audio/speech` (OpenAI, Kokoro-FastAPI, Speaches, LocalAI, openedai-speech, …),
  ElevenLabs (native API), and a local engine.
- **[decided]** (user, 2026-12-06) Audio plays in the viewer (browser), not into a
  PipeWire sink.
- **[decided]** (user, 2026-12-06) API credentials (base URL, API key, …) are accounts in
  the Accounts window; plugin settings that need one link to it so users know to set it up.
- **[decided]** (user, 2026-12-06) v1 contributes: a Logic node that speaks a string, an
  Action step using it, and an optional TTS section on alert composites. Whole-string
  generation (no streaming).
- **[decided]** (user, 2026-12-07) No mouth movement in v1 — the main use is voicing
  chatters. Feeding TTS into lipsync may come later.
- **[decided]** (user, 2026-12-07) Unknown (plugin) nodes that a composite extension
  added to a built-in composite's graph are **skipped** when the plugin is missing; the
  composite keeps working.
- **[decided]** (user, 2026-12-07) When an extension runs longer than the alert, the
  behaviour is configurable per alert: **outlive** (audio continues after the visuals),
  **extend** (alert holds until done), **cut off** (audio stops with the alert).
- **[decided]** (user, 2026-12-07) Local engine: `sherpa-onnx` **2.x** (no 1.x pin).
- **[decided]** (user, 2026-12-07) A speech queue ships in v1, with the play mode
  **overlap / interrupt / queue** configurable down to the Logic node input, so it can
  change per message. *(Supersedes "no queue in v1", 2026-12-06.)*
- **[decided]** (user, 2026-12-07) The local engine's packages (sherpa-onnx wasm,
  espeak-ng wasm) are **lazy-loaded** on first use of the local provider, not bundled in
  the plugin zip — users of an endpoint never download them.
- **[decided]** (user, 2026-12-07) Kokoro is offered as a local option despite CPU
  speed; alerts are **delayed until generation is finished** rather than shown early.
- **[decided]** (user, 2026-12-07) No `apiVersion` bump: the hooks are additive, the
  host stays on plugin API 2 (SDK minor bump), and the TTS plugin requires the new host
  through its manifest's `vspark` semver range — so API 2 plugins (Spotify, template)
  keep loading. *(Supersedes an earlier "bump it" the same day.)*
- **[decided]** (user, 2026-12-07) Queue **channels**: each utterance names a channel;
  every speak node, step and alert section defaults to the same project-wide channel.
- **[decided]** (user, 2026-12-07) Play modes: `queue`, `overlap`, `interrupt` (stops the
  channel's current utterance only) and `interrupt + clear` (also drops the waiting ones).
- **[decided]** (user, 2026-12-07) The local Kokoro engine can load **community voices**
  (e.g. German Kokoro), in addition to the curated catalog.
- **[decided]** (user, 2026-12-07) Alert readiness timeout is a per-alert setting,
  default 20 s.
- **[decided]** (user, 2026-12-07) v1 includes a skip / clear control (Logic node +
  Action step).
- **[observed]** Plugin `ctx` has no audio API; `MediaControlManager.playSound` only
  plays a stored asset by id via the `sound_cue` model (`media_control/manager.ts`).
- **[observed]** Plugin account providers support only `kind: 'oauth_pkce'`
  (`packages/plugin-sdk/index.d.ts`); secret app fields exist (`set_app_secret`,
  `plugin_apps.secrets`).
- **[observed]** The alert composite's queue graph pops one alert per fixed clock tick
  (`gap`) and its fade `track_clip` has a fixed duration (`showFor`) —
  `presets/builtin_presets/composites.ts`, `@vspark/shared/composites` `ALERT_COMPOSITE`.
  "Extend" therefore needs completion-paced popping, not just a longer clip.
- **[observed]** Plugin API 2 / SDK 0.2.x is only on `feature/action-triggers-steps`
  (unreleased, SDK unpublished).

## Spike results (2026-12-06/07, Linux x64, 16 cores, ~8 s utterance)

| Setup | Synth time | Real-time factor |
|---|---|---|
| Piper de thorsten-medium, native 1.13.8, 1 thread | 0.64 s | 0.08 |
| Piper, native 1.13.8, 4 threads | 0.28 s | 0.04 |
| Piper, wasm 1.13.8, 1 thread | 1.74 s | 0.21 |
| **Piper, wasm 2.0.3 + espeak-ng wasm (German phonemes)** | 0.28 s phonemize + 1.89 s | 0.23 |
| Kokoro int8 multi-lang, native 1.13.8, 1 / 4 threads | 9.3 / 6.8 s | 1.09 / 0.80 |
| Kokoro int8 multi-lang, wasm 1.13.8, 1 thread | 17.2 s | 2.01 |

- sherpa-onnx 2.0 dropped espeak-ng: plain text needs a lexicon, otherwise pass
  `phonemeCodepoints` via `tts.generateWithConfig(text, { sid, speed, phonemeCodepoints })`
  (plain `generate()` ignores it).
- npm `phonemizer` is English-only. npm `espeak-ng` (1.0.2, wasm, ~18 MB, **GPL-3.0**)
  has German: `ESpeakNg({ arguments: ['--phonout','out','-q','--ipa','-v','de', text] })`.
  Output contains language-switch markers like `(en)…(de)` that must be stripped;
  commas are dropped — Piper's own phonemizer keeps punctuation, so expect some prosody
  loss until handled.
- Sizes: `sherpa-onnx` wasm 16 MB (one package for all platforms); native addon
  33 MB per platform; Piper voice ~65 MB; Kokoro multi-lang ~127 MB.
- Kokoro is too slow on CPU for whole-string generation (7–17 s for 8 s of speech).

## Files in scope

Host (this repo):
- `packages/plugin-sdk/index.d.ts`, `packages/backend/src/plugins/context.ts` — new
  `ctx.media` (play / stop generated audio).
- `packages/backend/src/media_control/manager.ts`, `packages/shared/src/types.ts`
  (`SoundCue`), `packages/frontend/src/mesh/soundCues.ts` — cue carrying a transient
  audio URL instead of an asset id, plus stop-by-cue.
- `packages/backend/src/plugins/accounts/*`, `PluginAccountsSection.tsx`, SDK — an
  `api_key` provider kind (declared fields + secret fields, no OAuth; status check hook).
- `packages/frontend/src/components/actions/SchemaForm.tsx` (+ composite settings
  form) — `account` control shows "Set up in Accounts" link when none exists.
- `packages/shared/src/composites.ts`, composites editor UI, plugin loader
  (backend + editor), `presets/builtin_presets/composites.ts` — composite extensions.
- `packages/backend/src/signal/engine.ts` / graph build — skip unknown nodes that are
  marked as extension nodes.
- i18n (en/de) + help pages for every new generic UI element.

Plugin repo `vspark_tts`:
- `shared.mjs` (step type, composite extension, form), `backend.mjs` (providers, node,
  local engine manager), `locales/{en,de}`, `help/{en,de}`.

## Out of scope

- Mouth movement / lipsync from TTS.
- Streaming synthesis.

- Azure, Google, Amazon Polly providers.
- 3D alert variants.

## Approach

### Host: generic hooks

1. **Generated audio playback** — `ctx.media.play(projectId, { data, mime, volume })`
   → `{ cueId, durationSec? }`, and `ctx.media.stop(projectId, cueId)`. Backend holds
   the bytes briefly and serves them from a short-lived URL; the `sound_cue` document
   gets a `url` alternative to `assetId`. Viewer plays it as today
   (`useSoundCues`). Must be served to remote viewers too — check against the mesh
   asset-transfer path rather than adding a side channel (mesh is the sole channel).
2. **`api_key` account providers** — `defineProvider({ kind: 'api_key', fields,
   secretFields, test? })`: account created from the form, no OAuth, secrets via the
   existing write-only path; optional `test(creds)` sets the account status.
3. **Account link in forms** — the `account` control, when no account for the provider
   exists in the project, shows a link opening the Accounts window at that provider.
4. **Composite extensions** — plugins contribute
   `compositeExtensions: [{ type: 'alert', id, group, settings, graphNodes, edges }]`.
   Enabling the section inserts the nodes into the composite's graph part (marked as
   extension nodes owned by `<pluginId>`); disabling removes them. Unknown extension
   nodes are skipped at graph build (decided). Settings render as an extra group in the
   composite settings panel.
5. **Extension readiness** — an extension node can hold the alert instance until it
   reports *ready* (TTS: generation finished), so the alert shows only once the speech
   can start with it (decided, 2026-12-07). Generic, with a per-alert timeout setting
   (default 20 s) after which the alert shows without the extension's contribution.
6. **Extension duration + overrun policy** — an extension node can report "busy for N
   seconds" for the current alert instance. The alert gets a generic timing setting
   *When an extension runs longer*: outlive / extend / cut off. Extend needs the queue
   to release the next alert on completion instead of a fixed tick, and the fade clip
   to hold; cut off calls the extension's stop (→ `ctx.media.stop`).

### Plugin `vspark_tts`

7. **Providers** — one interface `synthesize(text, voice, opts) → { data, mime }`:
   - OpenAI-compatible: account `{ baseUrl, apiKey(secret), model }`; voice free text
     with suggestions from `GET /v1/audio/voices` when the server offers it.
   - ElevenLabs: account `{ apiKey(secret) }`; voices from its voices endpoint;
     model select.
   - Local: no account. On first use the plugin downloads, into its data dir, the
     engine packages (`sherpa-onnx` 2.x wasm, `espeak-ng` wasm — pinned versions,
     SHA-256 checked) and the chosen voice. Engines: Piper (curated voices incl.
     `de_DE-thorsten-medium` and an English one) and Kokoro (official voices). Runs in
     a worker thread. Settings show download state / size.
   - Community voices (Kokoro): loaded from a URL / Hugging Face repo. Community German
     Kokoro ships as its own fine-tuned model + voices, so a "voice" here is a model +
     voices + tokens bundle. Unlike the curated catalog it is not hash-pinned: the UI
     marks it unverified and shows size and licence where known.
   - Providers are asked for WAV/PCM output (OpenAI `response_format: wav|pcm`,
     ElevenLabs `pcm_*`) so the backend knows each utterance's exact duration —
     needed by the queue and the alert hooks without a playback report from viewers.
8. **Speech queue** (plugin backend, per project): named **channels**; everything
   defaults to one project-wide channel. Per utterance, mode:
   - `queue` — appended to the channel; plays after the current one;
   - `overlap` — plays immediately, alongside whatever is playing;
   - `interrupt` — stops the channel's current utterance and plays now; waiting ones stay;
   - `interrupt + clear` — as interrupt, and drops the channel's waiting utterances.
   Queued items are generated ahead while earlier ones play. Option: max queue length.
   Control: `<id>_tts_control` node + Action step — skip current / clear channel.
9. **Logic node** `<id>_speak` — inputs: `trigger` event, `text`, provider/account,
   voice, volume, `mode` (value input, so it can differ per message), `channel`
   (default: the project-wide channel);
   outputs: `started`, `finished` events (+ duration).
10. **Action step** `<id>_speak` via `sdk.actions.sinkStep`, text as a template input
   (e.g. `${user}: ${message}`), mode, channel, max-length option.
11. **Alert extension** — "Text to speech" section: enable, text template, provider,
   voice, volume, mode/channel; uses hooks 5 and 6.
12. i18n en/de and help pages in the plugin; host help for the generic UI.

## Acceptance / verification

- `pnpm lint`, `pnpm test`; new backend tests for `ctx.media`, `api_key` providers,
  composite extensions (insert / remove / skip-unknown), overrun policies.
- Frontend tests for the account link and the extension settings group.
- e2e: fixture plugin with an alert extension; `vs-` handles blessed.
- Manual: each provider speaks a chat command in the viewer / OBS browser source; an
  alert with TTS in each overrun mode; uninstall the plugin → alerts still play.

## Open questions

- None at planning time. Implementation details (e.g. max queue length default,
  curated voice list) are the worker's to propose.
