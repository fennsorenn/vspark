-- 049_plugin_app_secrets: secret app credentials of plugin providers (e.g. a
-- client secret), plugin-system stop-gap (dev-notes/modules/plugins.md#secrets).
--
-- Server-only, like the other credentials (Twitch client_secret, OBS password,
-- tokens): written through a `plugin_command` request (set_app_secret), never
-- part of the `plugin_app` mesh document — readers only see `hasSecret`.
-- Plaintext, like those; the mesh secret type (principle 9: own rtype,
-- write-only, encrypted at rest) is deferred (plans/mesh-secrets-handoff.md).

ALTER TABLE plugin_apps ADD COLUMN secrets TEXT NOT NULL DEFAULT '{}';
