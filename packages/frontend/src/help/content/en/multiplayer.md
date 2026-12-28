# Multiplayer connections {#multiplayer}

Connect your vspark server to another person's server to **share avatars live** —
their tracked avatar appears in your scene, driven in real time, with no port
forwarding on either side.

All of it happens in the **Multiplayer** window: open it with **Multiplayer**
in the top bar. The button turns green while someone is connected (hover it to
see who), and a red number on it counts the connection requests waiting for
you.

Connections go through a small public **rendezvous** server. vspark ships with a
default one, so this works out of the box — your host can point at a different
one, or turn multiplayer off entirely. The actual avatar/pose data flows
**peer-to-peer** between the two servers; the rendezvous only helps them find
each other.

## The window at a glance {#window}

From top to bottom:

- The **status line** says whether you can connect: **Ready to connect** once
  your server has reached the rendezvous, **Connecting…** while it tries, and
  **Offline** when it can't reach it. **Share…** on the right shares what you
  have selected (see [Sharing objects](#sharing)).
- **Your name (this project)** is the name others see you as.
- **Incoming requests** appear only while someone is waiting for you.
- **Pair with someone**, **Contacts**, **Shared by you** and **Advanced** are
  sections you can fold and unfold by clicking their headers; vspark remembers
  which ones you left open. **Pair with someone** opens by itself while you have
  no contacts yet.
- **Advanced · direct connections** is for troubleshooting: how many servers
  your server has a direct link with (**Direct mesh**), and the raw state of the
  link to the rendezvous.

## Your server ID {#identity}

Each server has a permanent **ID** (a cryptographic fingerprint). It's how
contacts recognise you even when your IP changes. You don't have to handle it
yourself: pairing exchanges the IDs, and the Multiplayer window shows people by their
name.

## Pair with someone {#pairing}

You only pair **once** with each person; after that you reconnect with no code.
One of you creates a code and sends it to the other, who enters it:

- **Create code** → a short one-time code. **Copy** puts it on the clipboard
  (it briefly shows ✓); send it to the other person, for example in a chat.
- **Enter a code from someone…** → paste the code you were sent and click
  **Join**. When it works, the window says **✓ Paired with *name***.

Either way, both servers save each other as **contacts**. A code works only
once, and only for a short while. If joining fails, the reason shows right
under the code field: **Pairing code not found or expired** means the code was
mistyped, already used or too old (ask for a new one); if the person who made
the code is offline, ask them to open vspark and try again.

## Opening vspark on another device {#device-code}

vspark only lets a browser in after it has been connected once. A browser on the
computer that runs vspark is connected automatically — also when you open one of
the computer's other addresses (for example a Docker or network address the
console lists) instead of `localhost`.

To open vspark from **another device** (a laptop, a tablet):

1. Open vspark's address in that device's browser.
2. It asks for a **device code**. The current code is printed in vspark's console
   window, and shown at the top of the **Multiplayer** window on the vspark computer.
3. Enter it. The browser stays connected from then on.

Two settings decide this, each a comma-separated list of networks:

- `VSPARK_ALLOW_LAN` — which devices may connect at all. Without it, only this
  computer (`self`). `VSPARK_ALLOW_LAN=self,lan` also lets in your local
  network, `self,lan,tailscale` your Tailscale devices too; `any` lets in
  everyone, `0` only `localhost`.
- `VSPARK_TRUSTED_NETWORKS` — which of those connect **without** the code.
  Without it, the same as `VSPARK_ALLOW_LAN`: everyone who may connect skips
  the code. Set for example `VSPARK_TRUSTED_NETWORKS=self` to let your network
  in but still ask its devices for the code.

Ranges (`192.168.1.0/24`) and single addresses work in both lists too.

Each code works once; after a few wrong tries vspark picks a new one. This is not
the same as the multiplayer **pairing code** above, which links two vspark
servers.

## Incoming requests {#requests}

The first time a contact connects in a session, you get a prompt to **Accept** or
**Reject**. Accepting trusts them for the rest of the session (about 12 hours, and
across a restart), so reconnects are friction-free. **Disconnecting** a contact
manually clears that trust, so they're prompted again next time.

## Contacts {#contacts}

Everyone you have paired with, in one list: the people you are connected with
first (**· online**, with a green dot), then the others (**· offline**, with a
hollow dot).

- **Connect** opens a live link with an offline contact.
- **Disconnect** closes the live link again; the contact stays in the list.
- **✕** removes an offline contact entirely after you confirm **Unpair?**
  (you'll need to pair again to reconnect).

For someone online, expand their **Shared with you** section to see the
objects and scenes they share with you. The list comes from what they shared
with your server, so it is there as soon as you are connected and shows what
they share now. If your vspark versions differ, a warning shows under their
name (see [Versions](#versions)).

## Sharing objects {#sharing}

Sharing has two sides:

- **Offer an object** — right-click any object in the scene tree and pick
  **Share with**, then choose a connected member (or **Everyone connected**). A
  check mark shows who it's currently shared with. You can also right-click a
  **scene** row to share the whole scene the same way. To stop sharing, use
  **Unshare** under **Shared by you** in the Multiplayer window.
- **Share… in the Multiplayer window** opens the same choice for what you have
  selected in the scene tree: one object, or several at once. With nothing
  selected, it shares the scene you have open. It is greyed out while nobody
  is connected, and for objects someone else shared with you.
- **Place a shared object** — open a connected member's **Shared with you** list
  and hit **Place**. A 📡 **container** appears in your active scene holding
  their object; it follows their live edits. **Remove** takes it back out.
  Placing and removing are ordinary edits of your project: **Undo** reverses
  them. Objects are placed in your own scenes: while a scene someone shares
  with you is active, **Place** is not available.

The placed item is an opaque **container** you own: you can move, rotate and
position *it* (the shared object follows, since it lives inside), but its
internals are the owner's — they don't show in your tree and you can't edit
them. The contents are a live **projection**: they're restocked from the owner's
copy whenever you're connected, and vanish if the owner stops sharing or
disconnects (the container stays and refills when they're back).

### Sounds for the people who mount your scenes {#shared-sounds}

When you share a **scene** with someone, they can mount it into their own
project. Your project's sounds — **Play sound** responses, alerts, text to
speech — normally play only in *your* viewers. To let one of them hear them
too, open **Multiplayer → Shared by you** and tick **Play this project's
sounds for *name*** under the scene. It's off until you turn it on, and it's
per person. They hear the sounds in the project where they mounted your scene,
as long as you're connected.

### Scenes shared with you {#mounted-scenes}

A **scene** someone shares with you shows under their **Shared with you** list
with a **Mount** button. Mounting adds a scene to your current project that
shows theirs: what either of you changes inside it shows up on both sides. The
scene's content stays the author's — your server keeps a copy while you have
it mounted, and gets it from the author whenever they are reachable. You can
mount the same scene more than once, for example in two projects.

The chain icon next to a mounted scene shows its state: green while the
author's server is linked to yours, red while it is not, and the tooltip says
**no longer shared with you** once the author stopped sharing it.

**Deleting a mounted scene only removes it from your project.** The author
keeps their scene, and it stays in your **Shared with you** list, so you can
mount it again. **Undo** of the delete puts the scene back in your project,
together with your camera view layers of it in Compose. This works even while
the author is offline: the content comes back once they are reachable.

When the author stops sharing the scene, its content leaves your project: no
local copy stays behind. The scene itself stays in your project, marked as no
longer shared, until you delete it. While a scene is mounted, your server
keeps its copy across restarts, so the scene shows its content even while the
author is offline; their changes reach you once they are online again.

## Editing a shared object {#editing}

By default a shared object is **read-only** for the people you share it with.
When you offer one, the **Share with** menu has an **Allow editing** toggle: turn
it on *before* picking a member to give them edit rights as well as viewing.

A member who's been granted editing sees the shared object's inner nodes in their
own tree (not just the opaque container) and can select, move, recolour, rename,
**add child objects to** and **delete** them. Every such change is a *request* to
you, the owner: it's applied to **your** copy first (your machine stays the single
source of truth) and then echoed back live to everyone who has the object —
including the editor. Revoking the share, or turning **Allow editing** off, stops
further edits immediately.

One limit in this version: editors can only change the object's **structure and
properties**, not attach **assets** (models, images, audio) to it. Those files
live only on the editor's own machine, so dropping an asset onto a shared object
is declined — add assets on the owning server instead.

## When a change is refused {#refused}

Your edits show up straight away, before the machine that owns the thing you're
editing has agreed to them. Almost always it does agree and you never notice.

When it doesn't — the owner revoked your editing rights mid-session, or the
change wouldn't be valid on their copy — the value snaps back to what it was and
a short message appears in the bottom-right corner explaining why. That snap-back
is the system keeping your screen honest, not a glitch: the owner's copy is the
one that counts, so anything they decline is undone everywhere, including here.

The message disappears on its own, or you can close it with the **×**. If one
keeps coming back for the same edit, the refusal is repeating rather than the
notice — check that you still have editing rights on that share.

## Versions {#versions}

vspark servers, and the pages they serve, only talk to each other when they run
the same version. Anything else could misread what the other side sends, so
instead of half-working they don't exchange anything at all.

- **"This page is out of date"** means the page you have open and its vspark
  server differ — usually vspark was updated while the page stayed open. Reload
  the page; it then loads the server's current version.
- **Collaborators** need the same vspark version too. If you and the person you
  share with run different versions, your servers stay connected but share
  nothing until one of you updates.
