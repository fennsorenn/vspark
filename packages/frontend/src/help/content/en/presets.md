# Presets {#presets}

Presets let you save a node or compose layer — along with all its settings —
as a reusable building block. Once saved, you can drop the same setup into any
scene with a single click, without having to configure everything from scratch
each time.

## What is a preset? {#what}

A preset is a snapshot of a scene node (such as an avatar, camera, or light)
or a Compose layer, including its components, animations, and property values.
Think of it as a template you can reuse across projects.

vspark ships with a set of **built-in presets** for common setups. You can
also build and save your own from anything you've already set up in a scene.

## Saving a preset {#saving}

1. Select the node or Compose layer you want to save in the scene graph.
2. Open the **Preset Library** panel and click **Save**.
3. Give the preset a name and an optional description.
4. If the preset references asset files (VRM models, audio clips, images),
   tick **Embed assets** to bundle them into the preset so it works when
   shared with other projects. Leave it unticked to keep file sizes small
   when you only use the preset within the same project.
5. Click **Save** to confirm.

The preset now appears in the **Project** section of the library.

You can also click **Copy** to copy the current selection to the clipboard
as a one-off transfer without saving a named preset.

## Adding a preset to your project {#using}

To drop a preset into the scene, click **Add to scene** on any preset card in
the library. The button stays greyed out until a scene of the right kind is
open (a 3D scene for scene node presets, a compose scene for Compose presets).
vspark places it:

- as a new node under the currently selected node, if it's a **scene node**
  preset.
- as a new layer under the currently selected layer, if it's a **Compose**
  preset.

Built-in presets work the same way — just click **Add to scene** on the card.

You can also add the contents of a `.json` file exported from another vspark
project with **Insert from file…**, or **Paste** one you copied to the
clipboard on another machine. Both put the objects straight into the current
scene; they don't add a card to the library — to keep one, select what was
inserted and click **Save**.

## Presets in themes {#themes}

**Theme** on a preset card copies the preset into a theme. A theme's presets
show at the top of the library under the theme's name and travel with the
theme's file (see **Looks & themes** → *Presets in a theme*). Drag a
preset onto another section to move it; hold **Ctrl** (**⌘** on a Mac) to
copy it (see **Looks & themes** → *Files in a theme*).

## Selecting several presets {#select-several}

Click a card to select it, **Ctrl**-click (**⌘** on a Mac) to add or remove
one, **Shift**-click to select a range. **Ctrl+A** selects all, **Esc**
clears the selection.

Right-click a selected card for actions on all of them:

- **Add … presets to the scene** places every selected preset, one after the
  other.
- **Export** downloads each one as its own `.json` file.
- **Add to theme** copies the selected project presets into a theme.
- **Move to** / **Copy to** move or copy them to a theme or the project.
  Dragging one of the selected cards moves them all.
- **Delete** (or the **Delete** key) asks once, then deletes them all.
  Presets in a theme come back with undo; presets saved in the project don't.
  Built-in presets can't be deleted and are left out.
