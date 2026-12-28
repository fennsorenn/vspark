# Assets {#assets}

The **Assets** dock at the bottom of the editor is where you bring your own
files into vspark. Upload once, use everywhere: the same file can be applied
to multiple objects in your scene without being re-uploaded.

## What are assets? {#what}

Assets are files you add to a project so vspark can use them. They stay stored
inside the project and are always available across your sessions. The kinds of
files vspark accepts are:

- **3D models / VRM** — your avatar or any other 3D object (`.vrm`, `.glb`, `.gltf`).
- **Animations** — movement data you apply to an avatar or model (`.fbx`, `.bvh`).
- **Images** — stills used as textures, overlays, or scene backgrounds (`.png`, `.jpg`, `.webp`, `.gif`, and more).
- **Videos** — video clips placed in the scene or in the Compose view (`.mp4`, `.webm`, `.mov`, and more).
- **Audio** — sound files played as part of the scene (`.mp3`, `.wav`, `.ogg`, and more).

Files can also belong to a theme: they then show in the theme's own section
and travel with its theme file. Drag a file onto a section to move it (see
**Looks & themes** → *Files in a theme*).

## Uploading files {#uploading}

There are two ways to add files to the Assets dock:

1. **Drag and drop** — drag one or more files from your file manager and drop
   them anywhere onto the Assets dock. vspark detects the file type
   automatically and switches to the right tab when the upload finishes.
2. **Upload…** — the button at the right end of the dock's tab bar, on every
   tab. A file picker opens where you can choose one or more files of any
   kind (models, animations, images, videos, audio); vspark works out each
   file's type and switches to the right tab when the upload finishes. A
   `.zip` that holds a Live2D model is unpacked and uploaded as that model.

The **▾** next to **Upload…** opens a menu:

- **Files…** — the same picker as **Upload…**.
- **Upload Live2D** — picks a Live2D model **folder** (see
  [Live2D](topic:live2d#uploading)).
- **Live2D Zip** — picks a zipped Live2D model; vspark unpacks it for you.

While files upload, the button reads **Uploading…** — with several
files, **Uploading 2 of 5…** shows how far along the batch is. There is no
per-file percentage, so a large model or video can sit on one file for a
while. If a file fails to upload, a message names it and says why; click
**Details** in the message for the technical reason.

Files you copy into the project's folder inside vspark's `uploads` folder (for
example `uploads/<project>/audio/`) show up in the Assets dock by themselves
within a second — no restart needed. Replacing a file there updates it too. If
you delete a file there, its card stays and shows **File missing**: put the file
back in the same place and everything that uses it works again. To remove a file
for good, delete it in the Assets dock.

You can also **drop image files straight onto the 3D viewport** — each image is
uploaded and added to the scene as a billboard (image plane) in one step.

## Asset categories {#kinds}

The dock is split into tabs, one per file type:

| Tab | What it holds | What it is for |
|-----|---------------|----------------|
| **Models** | `.vrm`, `.glb`, `.gltf` | Your avatar and any other 3D props |
| **Animations** | `.fbx`, `.bvh` | Motion clips to drive an avatar |
| **Images** | `.png`, `.jpg`, `.webp`, `.gif`, … | Overlays, textures, scene backgrounds |
| **Videos** | `.mp4`, `.webm`, `.mov`, … | Video props or Compose layers |
| **Audio** | `.mp3`, `.wav`, `.ogg`, … | Background music or sound effects |

You can also search within a tab using the search box on the right of the
tab bar — useful when you have many files. Search works on these five file
tabs; on the other tabs the box stays in its place but is greyed out.

## The dock's tabs {#tabs}

The tabs at the top of the dock are grouped:

- **Add** — **Create**, the things you can add to the scene.
- **Files** — **Models**, **Animations**, **Images**, **Videos** and **Audio**.
- **Attach** — **Behaviors** and **Effects**, added to the selected object.
- **Libraries** — **Presets** and **Looks**.
- **Timeline** comes last.

The open tab is filled and underlined in blue. A small yellow dot after a
tab's name means it fits the object you have selected — select an avatar and
**Animations** gets a dot, select a camera and **Effects** does. On the right,
always in the same place, are the search box, **Upload…** and the **?** for
the open tab.

While the left side shows **Compose**, the dock only shows what a compose
scene can use: **Create** becomes **Layers**, and **Models**, **Animations**,
**Behaviors** and **Effects** are hidden. If you had one of those open, it
comes back when you switch back to **Stage**. When something sends you to a
hidden tab — for example an upload of a model, or **Pick…** for a model in
the properties — the left side switches to **Stage** so the tab can show.

## Using an asset in your scene {#using}

Once a file is uploaded, you can put it to work in several ways:

- **Drag into the scene** — drag an asset card from the dock onto the scene
  tree on the left or onto the 3D viewport. A new object is created for you
  automatically.
- **Add to 3D scene / Add to Compose scene** — the main button on a card
  says where the file goes. While the left side shows **Stage**, it adds the
  file to the 3D scene (a model or avatar, an image as a billboard, a video
  or audio object). While it shows **Compose**, an image, video or audio
  file becomes a layer in the open compose scene.
- **Set as idle** — the main button on an animation card. It plays the clip
  as the selected avatar's idle loop. Until an avatar or model is selected
  it is greyed out, and its tooltip says what to select.
- **⋯ (More actions)** — opens the same menu as right-clicking the card:
  - **Apply to [name]** swaps the model, texture, video, audio or Live2D
    model of the selected object (or the source of the selected layer).
  - **Set as base** (animations) makes the clip the loop that live tracking
    stacks onto.
  - **Set as BG** (images, with a camera selected) uses the image as that
    camera's background.
  - **Move to** / **Copy to** a theme, and **Delete file…**.

An apply entry only shows in the menu when the right kind of object is
selected. When one can't be used yet, it is greyed out and its tooltip says
what to select — for example a billboard, particle system or camera for an
image.

## Selecting several files {#select}

You can work with several files at once in the Assets dock:

- **Click** a card to select it. **Ctrl-click** (**⌘-click** on a Mac) adds
  a card or takes it out again; **Shift-click** selects every card between
  the last one you clicked and this one. **Ctrl+A** selects all cards shown.
- Click an empty spot or press **Esc** to clear the selection.
- **Drag** one of the selected cards onto a theme's section to move them all
  there; hold **Ctrl** while dropping to copy them instead.
- **Right-click** a selected card, or click its **⋯**: **Move to**,
  **Copy to** and **Delete** act on all selected files.
- **Ctrl+Z** undoes a move or a copy of several files in one step (undoing
  a copy deletes the copies). Deleting can't be undone, so vspark asks first.
- Only the cards you can see stay selected: switching tabs, searching or
  folding a section away deselects the cards it hides.
