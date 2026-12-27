# Plugins {#overview}

**Plugins** add things to vspark without a new vspark release: new nodes for
[Logic](topic:logic) graphs, new [Actions](topic:actions) and responses, new
widgets in the layer palette, and connections to outside services such as
Spotify. A plugin's own help pages appear in this help window under its name.

Plugins run with the same rights as vspark itself, so only install plugins
you trust.

## Installing and managing plugins {#manage}

Open **Settings → Plugins** in the top bar.

- **Available** lists what your registries offer. **Install** shows which
  outside services the plugin will contact, then downloads it, checks that it
  is exactly the released package, and starts it — no restart needed.
- **Installed** lists your plugins. A dot on the **Plugins** button means an
  update is waiting or a change needs a restart.
- **Update**, turning a running plugin off, and **Uninstall** take effect the
  next time vspark starts; the window then offers **Restart vspark**. **Undo
  change** cancels such a pending change.
- Nodes and widgets of a plugin you remove stay in your projects as
  **⚠ Missing: …** and work again once it is back.

## Registries {#registries}

A registry is the list of plugins the window shows. vspark starts with the
official one. Under **Registries** you can add another (its address must start
with `https://`). Plugins from a registry you have not marked **Trusted** are
listed but cannot be installed. **Reset to default** returns to the official
list.

## Plugin accounts {#accounts}

A plugin that talks to an outside service adds its own block to the
**Accounts** tab of **Settings**. Accounts belong to a project, like Twitch accounts.

1. Create an app at the service (the plugin's help page explains where) and
   register the **Redirect URI** shown in the block. It starts with
   `http://127.0.0.1:` — services do not accept `localhost` there.
2. Enter the app's details (for example its client id) in the block.
3. Click **Connect** and sign in in the window that opens.

The first account of a service is the project's **default**; nodes and Actions
whose account is left empty use it. **Reconnect** appears when the service
asks you to sign in again. Your sign-in tokens never leave this computer.

Some services need no sign-in, only a few values — typically a server address
and an API key. Their block has **Add account** instead of **Connect**: fill in
the form and **Save**. vspark checks the values with the service and shows the
result as the account's status; **Check** runs that again. A saved key is not
shown again: leave its field empty when editing to keep it.

Where a node, an Action step or a widget setting needs such an account and the
project has none yet, it shows **Set up in Accounts**, which opens this tab
at the right block.

## Status circles and buttons {#field-controls}

Some plugin settings have small controls to their right:

- A **circle** shows the state of what the setting names, for example
  whether a voice has been downloaded: an arrow (not there yet — click to
  fetch it now), a filling ring (in progress), a check (ready) or a red mark
  (failed — hover it for the reason).
- A **button** runs something with the current settings, for example
  speaking a test sentence. Sound it makes plays only in this editor tab,
  even when **Sound** in the top bar is off; viewers and OBS sources do not
  hear it.

What each one does is explained on the plugin's own help page.

## Lists of entries {#records}

Some plugin settings are a list, for example the voices a text may switch
between. Each entry is a small card with its own settings:

- **+ Add** (or the plugin's own wording) adds an entry at the end.
- **↑** / **↓** move an entry; the order can matter (the first voice is
  where a text starts, for example).
- **✕** removes the entry.
- **▾** / **▸** fold an entry's settings away and back.

Circles and buttons inside an entry use that entry's settings.

## Missing plugins {#missing}

A node whose plugin is not installed (or not running) shows as
**⚠ Missing: …**. It and its connections are kept and do nothing until the
plugin runs again. When someone shares a scene with you, vspark can tell you
the name of the plugin a node needs, even if you do not have it.
