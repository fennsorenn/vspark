# Scene {#scene}

The **scene** is your 3D world, shown on the **Stage** tab. Everything your
audience sees lives here: your [avatar](topic:avatar), the camera that frames
it, lights, and any props or effects.

To rename a scene, click it in the scene list and then click its name again,
or press **F2**, or right-click it and choose **Rename…**: the name becomes a
field right there. **Enter** keeps the new name, **Esc** the old one. You can
also change **Name** in the scene's settings on the right.

## Nodes {#nodes}

Every item in a scene is a **node**. Common kinds include:

- **Avatar** — a VRM character.
- **Camera** — defines the viewpoint that gets streamed.
- **Light** — illuminates the scene.
- **Group** — an empty node used to organise or move several items together.
- **Props** — images, video, text, and particle effects.

Select a node to edit it in the **Properties** panel on the right.

To rename a node, click its name in the tree once it is selected, press
**F2**, or right-click it and choose **Rename…**: the name becomes a field in
its row. **Enter** keeps the new name, **Esc** the old one. **Name** at the top
of its Properties does the same.

Each node is one line in the tree. Its buttons show at the end of the row
when you point at it, move to it with **Tab**, or select it (also when several
are selected): the **lock** [locks](#lock) the node, the **eye** hides or shows
it, and **⋯** opens the node's menu, the same one a right-click opens. The menu
holds everything else, among it **Delete**, **Show behaviors, effects, clips
and logic** and, on a camera, **Preview effects in viewport** and **Open
viewer**. A hidden node keeps its crossed eye and a dimmed name.

After the name, the **⚙** pill with a number opens the section under the node:
its behaviors, camera effects, clips and logic graphs, and **+ Add…**. The
number counts behaviors and effects; a node with none has no pill (open its
section from **⋯** instead). On a camera, **✦** stays lit while effect
preview is on; click it to turn the preview off. A node (or scene) with clips
or logic graphs shows a small clapperboard (clips) or flow-chart icon (logic)
after its name: point at it for how many, click it to select the node and open
the section under it. The selected node spells them out on a line under its
row instead, for example **1 clip · no logic**; click either to open the
section.

On a scene row, **+** adds a node (it opens the Create palette), and **⋯**
holds **Delete scene** (**Remove** for a scene shared with you by someone
else). Right-click a row for everything else.

## Locking nodes {#lock}

Lock a node so you can't move it by accident: point at its row and click the
**lock**, tick **Lock node** under its name in Properties, or right-click it
and choose **Lock**. A locked node keeps a grey lock on its row.

- In a compose **camera view** a locked node can't be clicked or dragged: a
  click goes to whatever is behind it.
- In the Stage view it gets no move handles. With several nodes selected, the
  handles move only the unlocked ones.
- You can still select it in the tree, drag it in the tree, and change
  anything in its Properties.

A lock belongs to the node alone: its children are not locked with it.
Right-click a node with children for **Lock with children** and **Unlock with
children**, and a scene row for **Lock all nodes** and **Unlock all nodes**.
Each of these is undone in one step.

## Hierarchy {#hierarchy}

![Parent and children](/help/diagrams/scene-hierarchy.svg)

_A node’s children follow its transform: move or rotate the parent and everything beneath it comes along._

Nodes are arranged in a tree. A node can have children, and children follow
their parent: move or rotate the parent and everything under it comes along.
This is how you move a whole set at once; to make a prop follow a hand, attach
it to a [bone](#attach-bone).

You can rearrange the scene list by dragging. Drop a node **onto** the middle of
another node (or anywhere among its children) to make it a child of that node; a
highlighted row means it will nest inside. Drop it on the **upper or lower edge** of
a row — a green line shows this — to move it to that row's level, into the same
group as that row. The list keeps no custom order, so the node joins that level
but does not stay at the exact spot between the two rows.
You can drag a node onto **another scene** (its row, or its node list) to move it
there. Hold **Ctrl** (**⌘** on Mac) while you drop to drop a **copy** instead of
moving the original — the copy includes the node's whole subtree, behaviors, and
logic.

Right-click a **scene** row to add a node, or paste a copied node or logic graph,
at the scene's top level.

## Attach to a bone {#attach-bone}

A hat on the head, a sword in a hand: attach a node to one of an avatar's
(or a rigged model's) **bones** and it follows that bone as the avatar moves.

In the scene list, **drag** the node onto the avatar's row and hold it there
for a moment. A **body map** opens under the row: a figure with a dot for each
main bone (head, neck, chest, spine, hips, shoulders, arms, hands, legs and
feet). Move onto a dot — it lights up, and so does the bone on the avatar in
the 3D view — and release to attach the node there. Hold **Ctrl** (**⌘** on
Mac) while you release to attach a **copy** instead. Releasing on the row itself
still makes the node a plain child of the avatar.

To paste a copied node onto a bone, **right-click** the avatar's row and choose
**Paste onto bone…**. The body map opens; click a dot, or type a bone's name
into **Type a bone…** and pick it from the list.

An attached node is listed under the avatar with a note such as **on Head**.
Its Transform is then measured from the bone, so adjust its position and
rotation to sit right on the body part.

In the node's **Properties**, **Attached to** shows the bone. Click it to open
the body map and choose another bone: the node stays where it is on screen and
from then on follows the new bone. **Detach** takes it off the bone and puts it
at the scene's top level, also where it is on screen. Dragging the node onto
another node or onto the scene detaches it too.

**Eyes, jaw and fingers** have their own close-up of the head and of each
hand. While you drag, hold the node over the head or a hand dot for about a
second: the map switches to the close-up, and you drop on the exact bone there.
When choosing by click, use the small **magnifier** next to the head or a hand.
The **arrow** at the top of a close-up goes back to the whole body — click it,
or hold a drag over it for a moment. Toes have no dot: type their name in the
search (for example *toes* or *left eye*).

**All bones** under the map lists the model's whole skeleton as it is built,
with each bone's own name from the model file and, where it is one, the body
part it stands for. Click a bone to choose it. This also reaches bones that
have no body part, such as hair, a tail or a sword strap. A bone whose name
another bone has too is shown greyed out and can't be chosen. The list appears
once the model is loaded in the 3D view.

Bones also work on **models** (glTF/GLB), not only on VRM avatars. For a
model with a common rig (Mixamo, Unreal, Blender Rigify, VRoid and similar)
vspark recognizes the body parts from the bone names and shows the body map.
If a guess is wrong, pick the right bone under **All bones**. A model whose
bones don't follow a human body (an animal, a prop with a few bones) gets
the bone list only, both when you drag and when you choose by click.

While the body map is open, the 3D view shows the model's skeleton.

You can also attach in a **camera view** in Compose, by dropping an object
onto the body part you want — see [Attach to a bone](topic:compose#attach-bone).

## Selecting several nodes {#select-nodes}

- **Click** a node to select it; **Ctrl-click** (**⌘-click** on a Mac) adds a
  node or takes it out again; **Shift-click** selects every node between the
  last one you clicked and this one, as the list shows them. **Ctrl+A**
  selects all shown nodes of the active scene, **Esc** clears the selection.
  Clicking a selected node keeps it selected.
- The gizmo in the 3D view sits in the middle of all selected nodes: moving,
  turning or scaling it does the same to every one of them, around that
  middle, and **Ctrl+Z** undoes it in one step.
- The **Properties** panel shows what the selected nodes have in common:
  position, rotation and scale at the top, then their kinds with a count (for
  example "2 Camera · 3 Light"). A change at the top goes to every selected
  node. Click a kind to open its settings: a change there goes to every
  selected node of that kind — only the value you changed. With only one kind
  selected, its settings are open right away. A field shows **mixed** when
  the nodes have different values in it. The name stays per node.
- **Delete** (the key or the right-click menu) removes all selected nodes
  after one question — and if some of them have children, one choice for
  all: delete those too, or keep them. **Ctrl+Z** brings everything back in
  one step. Parts of a composite stay where they are.
- **Drag** one of the selected nodes onto another node to make them all its
  children, or onto the edge of a row to move them all to that row's level — within the same
  scene. **Ctrl+Z** undoes it in one step.
- **Copy** several nodes at once: **Ctrl+C**, **Copy N nodes** in the
  right-click menu, or a drag with **Ctrl** held (dragging them onto another
  scene moves them there). **Save** in the Presets tab makes one preset
  of all selected nodes; pasting or adding it brings them back side by side.
- **Duplicate** with **Ctrl+D** or **Duplicate node** / **Duplicate N nodes** in the right-click menu: each
  selected node is copied with everything below it and placed next to the
  original, and the copies are selected. Parts of a composite aren't
  duplicated on their own.

## Several behaviors or effects {#select-components}

Under the nodes in the tree, **Ctrl**-click (**⌘** on a Mac) behaviors to
select several — also under different nodes, for example *Breathing* on all
your avatars — and **Shift**-click for a range. Camera effects work the same
way; behaviors and effects are selected separately. Right-click one of them
to **Copy**, **Enable**, **Disable** or **Remove** them all; removing several
asks once, and one **Ctrl+Z** brings them back. The **Delete** key on a
clicked behavior or effect removes it (or all selected ones) — not the node —
and **Esc** clears the selection.

To paste copied behaviors or effects, open **+ Add…** under the node you want
them on and pick **Paste**. A camera has each effect only once, so effects it
already has are skipped.

## Cameras {#cameras}

The camera decides what your viewers see. You can position it, point it at your
avatar, and create more than one for different shots. Each camera can also have
its own visual effects, such as bloom or depth of field.

## Lights {#lights}

Lights set the mood. Realistic [materials](topic:avatar#materials) react to
them, while toon-style materials mostly ignore them. Try a key light plus a
softer fill light for a flattering look.

## Compose {#compose}

The **Compose** view places 2D layers — overlays, images, browser sources, your
webcam frame — in front of or behind the 3D render. This is where you build the
final framing for your stream, independent of the 3D scene itself.

While Compose is open, the dock at the bottom shows only what a compose scene
can use: **Create** is called **Layers**, and the 3D-only tabs (**Models**,
**Animations**, **Behaviors**, **Effects**) are hidden (see
[The dock's tabs](topic:assets#tabs)).

## Undo & redo {#undo}

The undo and redo arrows in the top bar (or **Ctrl+Z** / **Ctrl+Shift+Z**,
**Ctrl+Y** to redo) step your recent edits backward and forward. Undo works per
action — one press reverses one change. In a shared session, undo only affects
*your own* edits, and it steps aside safely if a collaborator has changed the
same thing in the meantime, so it never quietly overwrites their work.

Deleting is an action like any other: one undo brings back a deleted node or
a whole deleted scene, with its children, behaviors and logic graphs.
