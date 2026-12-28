# Behaviors {#behaviors}

A **behavior** is something you attach to a node to make it do something on its
own. Behaviors are the bridge between the outside world (your camera, your
microphone, your tracking app) and your [avatar](topic:avatar).

You add behaviors from the **Behaviors** tab and attach them to a node. A single
avatar can have several behaviors running at once — for example tracking *and*
lip sync.

## A behavior's settings {#settings}

Click a behavior under its node in the **Stage** tree to open its settings:
they take over the Properties panel. The line at the top (**← node name /
behavior name**) takes you back to the node the behavior belongs to.

The top of the settings shows:

- **?** — opens the help section for this kind of behavior.
- **On / Off** — switches the behavior on or off, the same as the dot at the
  end of its row in the tree. A behavior that is off keeps its settings but
  does nothing.
- **Status** — for behaviors that receive something, whether it arrives:
  *Waiting for a connection* until the sending app connects, then
  *Receiving · tracking* while a face or body is being tracked. Lip sync
  capturing on the server shows whether audio arrives.

Tracking receivers fold their settings into **Gaze**, **Face mappers** and
**Calibration**; each section remembers whether you left it open.

An avatar's own panel ends with a **Behaviors** list: every behavior on it
with its status dots, and **Settings ›** to open that behavior's settings.

## A behavior's graph {#graph}

Under the hood every behavior (except **API control**) runs a
[Logic graph](topic:logic): the nodes that turn tracking data, microphone
input or a timer into motion. That graph belongs to the behavior and you can
edit it like any other graph — the settings in the behavior's panel keep
working, because the graph reads them through its **Settings** nodes.

The **Graph** row at the top of a behavior's settings shows:

- **Open graph** — opens the graph on the canvas. Changes take effect on the
  running behavior straight away.
- **Modified** — the graph differs from what the behavior's template
  generated. Moving nodes around does not count as a change.
- **Template update** — a newer version of vspark generates a different graph
  for this behavior. Unchanged graphs are updated automatically when vspark
  starts; a graph you edited is left alone and shows this badge instead.
- **No graph** — the behavior has no stored graph and runs its template.
- **Reset graph** — rebuilds the graph from the template. It asks first,
  because your edits to the graph are discarded. **Undo** brings them back.

Nodes that react to chat, hotkeys, OBS or triggers only receive those events
in Logic graphs, not in a behavior's graph.

## VMC receiver {#vmc}

**VMC** is a common standard that motion-capture apps use to send pose data over
your network. Tools like phone face-trackers and full-body suits can broadcast
VMC; the VMC receiver behavior listens for it and feeds it to your avatar.

You just tell it which port to listen on (the sending app shows this), and the
motion flows in. If the avatar's eyes look too far, see
[Gaze](topic:behaviors#eye-range).

## iFacialMocap receiver {#ifacialmocap}

**iFacialMocap** is an iPhone/iPad app that uses Apple's face tracking to capture
your expressions. This behavior receives that stream and drives your avatar's
**head, eyes and facial blendshapes** — it is a face-only source, so arms, hands
and legs keep playing their animation.

Both devices have to be on the same network. There are two ways to connect:

- **Fill in Device IP** with the address the app shows on your phone. vspark then
  asks the phone to start streaming, and reconnects on its own if the app is
  restarted.
- **Leave Device IP empty** and type one of the listed machine addresses into the
  app instead, then start streaming from the phone.

Either way both ends talk on port **49983**, the port the app uses.

### Nothing arrives, but the app says it is connected {#ifacialmocap-firewall}

This is almost always the **firewall** on your computer.

The app tells you it is connected as soon as it starts *sending*. It has no way
to know whether anything reaches vspark, so a blocked incoming port looks exactly
like a healthy connection from the phone's side — while vspark sits with a dark
connection dot and a motionless avatar.

Allow incoming **UDP on port 49983** and it starts working immediately, with no
restart needed. On Windows the prompt usually appears the first time vspark
opens the port; if you dismissed it once, the rule has to be added by hand.

If your head moves the wrong way — nodding up when you nod down, for example —
flip the matching switch under **Head Axes**. Once the directions look right,
sit in a relaxed neutral pose and press **Capture** so your resting posture
becomes the avatar's resting posture.

Expressions are mapped exactly like the [VMC receiver](topic:behaviors#vmc)'s —
same three face mappers, same custom mapping editor.

### Gaze: eyes looking too far {#eye-range}

Every avatar model sets how far its eyes may turn — usually only around 10°,
because anime-style eyes are large. iFacialMocap reports how far **your** eyes
actually turn, which is up to about 30°. Applied directly, ordinary eye movement
rolls the iris under the eyelids and the avatar shows the whites of its eyes.

**Fit eye movement to the model's eye range** (under **Gaze**) fixes that: your
eye rotation is scaled so that turning your eyes as far as **Physical eye range**
(30° by default) reaches the model's own limit, and anything further stops
there. Lower the range if the avatar's eyes feel sluggish; raise it if they still
look too far.

It is on by default for iFacialMocap. The [VMC receiver](topic:behaviors#vmc) has
the same setting, off by default: most VMC senders already fit the eyes to your
model, and fitting them twice would make them too small. Turn it on there only
if your sender passes raw eye angles through.

## Camera tracking {#tracking}

Camera tracking uses an ordinary **webcam** to estimate your face, hands, and
body pose — no special hardware required. It runs in your browser and sends the
result to your avatar.

This is the easiest way to get started: attach the tracking behavior, allow
camera access, and [calibrate](topic:avatar#calibration) once while standing
in a relaxed, neutral pose.

The **Face**, **Pose** and **Hands** toggles pick which parts are tracked.
**HQ face** controls how facial expressions are estimated: off (the default)
derives them cheaply from the face landmarks already being tracked, while on
runs a dedicated high-quality face model for more accurate expressions at the
cost of extra CPU — enable it only if your machine keeps a smooth framerate.

### Arm solve options {#arm-solve}

With **Use IK arms** off, the arms are calculated bone by bone from the
camera's body and hand points. The **Arm solve (experimental)** section lets you
switch the individual techniques on and off, so you can see what each one does
while you move. Everything on is the recommended setting.

- **Solve** — *Elbow hinge* treats the elbow as a hinge: the upper arm's
  rotation comes from the angle your arm makes at the elbow, and only the
  forearm turns with your hand. *Legacy* is the earlier method, which turns the
  whole arm to follow the hand; it is kept for comparison and flips easily when
  your fingers point at the camera.
- **Keep estimated joints** — keeps the forearm and hand moving when the camera
  can only guess where your wrist is (for example when it leaves the frame),
  instead of letting them drop to the rest pose.
- **Check elbow plane against wrist** — stops a guessed wrist position from
  flipping your upper arm.
- **No twist in the wrist** and **Ignore impossible wrist bends** — keep the
  hand from twisting or bending in ways a real wrist can't.
- **Distrust edge-on palms** and **Cross-check hand with body tracking** — the
  camera reads your hand's rotation poorly when the palm faces sideways, and
  sometimes mistakes the palm for the back of the hand. These make the forearm
  and hand move more calmly in those moments instead of jumping.
- **Confidence smoothing** — eases the parts the camera is unsure about toward
  their new position rather than letting them jump.
- **Hold single-frame jumps** — ignores a sudden large rotation until it has
  lasted a few frames. This removes flicker; very fast real movements arrive a
  moment later.

To compare, hold a pose that gives you trouble (fingers toward the camera works
well) and toggle one option at a time.

## Learned tracking {#learned}

Learned tracking estimates your **torso, head, shoulders, arms, hands and
fingers**, and your **legs**, from a webcam with learned models instead of
hand-written rules. It aims for a calmer result than camera tracking, especially
with your arms resting below the frame. If your legs are out of view (at a desk,
say), turn the legs' influence down in the mixer. Your **facial expressions**
come, for now, from conventional methods; they are mapped like the
[VMC receiver](topic:behaviors#vmc)'s.

It runs as a separate program, the **motiontracker runtime**, which vspark
starts and stops for you. It needs:

- the runtime itself: **Download runtime** in the behavior's properties fetches
  the version this vspark was tested with (about 18 MB, models included) and
  starts it. A local motiontracker copy works too: a `motiontracker` folder next
  to the vspark folder is used when nothing is downloaded, and a path set as
  `learnedTracker.runtimePath` in `config.json` always wins,
- [uv](https://docs.astral.sh/uv/), which installs the runtime's Python
  environment on first start (this takes a few minutes once).

The runtime opens the **camera** itself, so turn off camera tracking on the same
webcam. Pick the camera from the list; **Refresh** asks the runtime again. The
choice is remembered by device, not by its position in the list, so a camera
that was unplugged and plugged in again (also into another port) is found
again. A camera that is not connected shows as "(not connected)". The status
line shows whether the runtime is starting, running (frames per second,
latency) or stopped with an error.

When the camera is unplugged or stops sending pictures, the runtime reports an
error and retries by itself every few seconds, as it does after a crash.
**Restart runtime** stops it and starts it again at once.

**Fit to the avatar's proportions** (off by default) adjusts the arms so your
hands keep their positions relative to your body and to each other, even when
the avatar's proportions differ from yours. Without it the avatar copies your
joint angles. It's experimental: it can keep hands apart when they should touch.
It takes effect immediately, so you can switch it on and off to compare. It
needs an avatar loaded from a VRM file.

**Frame rate** sets how many camera frames per second the runtime processes.
Higher rates respond faster (at 20 fps about twice as fast as at 10) but use
more CPU (about twice as much at 20 fps) and show a little more shake; the
Smooth preset of the avatar's motion filter calms that. **History shift** is an
experiment for 20 fps: it reduces a slight flicker from one frame to the next.
Both take effect immediately.

**Tracker** picks how the runtime turns the camera's landmarks into a pose, for
comparison: the merger mg3 (the default), the older M1 lifter (upper body only),
the joint models s2h and nz2b, or a deterministic tracker that fits a skeleton
to the landmarks without a learned model. The list shows the trackers the
installed runtime offers. Switching takes effect immediately; the deterministic
tracker uses noticeably more CPU than the others.

The avatar follows only while a body is in view; the avatar's idle fallback
takes over after that. Calibration works like the VMC receiver's.

### Camera preview {#learned-preview}

**Camera preview** opens a floating window with what the runtime's camera sees:
the picture, the detected landmarks, or both, at the size you pick. The runtime
only sends it while the window is open. Close it with **✕**, or with **Esc**
while you are working in it.

## Lip sync {#lipsync}

Lip sync listens to your **microphone** and turns speech into mouth shapes, so
your avatar's mouth moves in time with your voice. It works even without face
tracking, which is handy if you'd rather not be on camera.

You can calibrate it to your own voice for sharper vowel shapes.

**Audio input** picks where the voice comes from:

- **Browser microphone** — open the media input window and choose a mic there.
  The browser tab has to stay open.
- **Server (PipeWire source)** — the vSpark server listens to an audio source on
  this computer by itself, with no browser tab needed. Enter the source's name,
  for example `my_sink.monitor` to follow everything played into the sink
  `my_sink`. This is how another program, such as an AI character's voice,
  drives the mouth. If OBS captures the same source, mouth and stream audio stay
  in sync. Linux with PipeWire or PulseAudio only: the option only appears
  when the server can capture audio.

  Below the source, a status line shows what the capture is doing:
  **Capturing**, **Waiting for audio** (the source is fine but nothing is
  playing into it), or **Capture failed** with the reason, for example an
  unknown source name. A failed capture keeps retrying by itself. In the
  scene graph, the behavior's dot lights up while audio arrives.

## Breathing {#breathing}

Breathing adds a subtle, automatic rise-and-fall to the chest and shoulders so
your avatar feels alive even when you're holding still. The amount of chest and
shoulder movement is adjustable.

## Stylized tracking {#stylized}

Accurate tracking is not always flattering tracking. A camera or a VMC suit gives
you exactly what your body did — including the moments where it lost your elbow
for two frames and threw your arm across the room, and including the fact that a
head turn moves only your head while the rest of you stands there like a
mannequin.

Stylized tracking is a **post-processor**. It sits between whatever is producing
your motion and your avatar, and it reshapes the motion on the way through, the
way a 2D avatar is rigged: a handful of broad **drivers** are read off your
performance — where your head is pointing, where your torso is leaning, how high
your arms are — and those drivers are then fanned back out across your whole body.

That fixes both problems at once.

**It looks more alive.** A head turn no longer stops at the neck: it travels down
through the chest, the spine and the hips, each a little less than the one above
and each a little later, so your body reads as one connected performance. The
head also stays level when your body leans, your shoulders lag behind a turn, and
each shoulder lifts when you raise that arm — the small things a person does
without thinking, that tracking almost never captures.

**It stops breaking.** The bones the rig drives are *rebuilt* from the drivers
rather than copied from tracking, and the drivers are capped at a fixed range and
not allowed to move faster than a person can move. A tracker that glitches can at
worst nudge a driver, so a broken frame becomes a small wobble instead of a
snapped limb.

### Presets

A preset is a starting point for the whole behavior — the body mapping, and
sometimes how much you have to move and how far the body trails. Everything after
it is yours to adjust; switching preset re-baselines anything you haven't
personally changed.

**Body follows head** *(default)* — you turn your head, and the chest, spine and
hips turn with it. The whole body leans into the look. Warm and engaged, and the
gentler of the two conventions.

**Body counters head** — you turn your head, and the torso twists the other way.
The contrapposto or S-curve read: theatrical, posed, more of a "character"
silhouette. It is not simply the first one reversed — the head and neck carry
noticeably more rotation to make up for the torso subtracting instead of adding,
so you still end up looking where you're looking.

**Head-driven, body follows** — your head is the *only* thing steering the
avatar. Torso and arm tracking are ignored completely. Reach for it in two
situations: you're using a face-only tracker (a phone or webcam face tracker
gives head rotation and nothing else — this makes that drive a whole body), or
your body tracking is too noisy to trust and the head is the one clean signal.
The body turns noticeably more per unit of head movement to make up for having no
other input.

**Head-driven, body counters** — the same, with the contrapposto twist: your head
steers, and the torso turns against it. Pick between these two the same way you'd
pick between the first pair; it's the same choice of character, on a head-only
signal.

In both head-driven presets, **nodding stays in your head and neck** rather than
travelling down the spine. That's deliberate: turning and tilting are whole-body
gestures — you pivot from the hips to look behind you — but a nod spread through
the spine stops reading as a nod and starts reading as a *bow*, which means
something else entirely.

**Expressive** — the same mapping as *Body follows head*, but it takes far less
movement to reach full strength, and the body trails further behind. For
performers who stay fairly still and want the avatar to read as animated anyway.
Note this one deliberately **amplifies**: your avatar rotates about 1½× as far as
you do. If you want faithful tracking with a livelier body, stay on *Body follows
head* and turn Amount up instead.

Neither of the first two is more correct; they are different characters. Try them
and keep the one that looks like your avatar.

(There is a second, separate coupling that runs the other way: your head always
counter-rotates against your *body's* lean, so your gaze stays level. That one is
on in every preset, because it is what makes a body read as a performer rather
than a puppet.)

### The controls

**Blend** is the dial between the two worlds: 0 is your tracking untouched, 1 is
fully stylized. Anywhere in between is a mix, so you can keep some of your own
precision and still get the follow-through. Start at 1 and come down if it feels
too smooth.

**Strength** is the quick overall adjustment: a multiplier on how far the
stylized motion travels. 1 is the rig as designed, below 1 tones the whole thing
down, and above 1 exaggerates it — up to double.

The two are easy to confuse, so: **Blend asks how much of the styling you want,
Strength asks how big it should be.** Turning Blend down lets more of your real
tracking show through. Turning Strength down keeps the styling in full control
but makes it move less. Notably, Strength can go *above* 1 to push past the
authored rig, which Blend cannot — it stops at "fully stylized". If the motion
feels right but too big or too small, reach for Strength; if you want more of
your own precision back, reach for Blend.

**Follow-through** is how far the body trails behind the drivers, in seconds.
Larger is looser and more cartoon-like; 0 makes everything move together. If you
want the motion to *overshoot* and settle rather than just catch up, pick the
**Springy** preset of the avatar's [motion filter](topic:avatar#motion-filter);
it layers on top of this.

**Rest bones the rig doesn't drive** sends everything outside the rig (fingers,
legs) back to its neutral pose instead of passing tracking through. Reach for it
when your hand tracking is the thing misbehaving.

### Response

The **Response** section decides how your movement becomes drivers. The three
*range* values are how far you have to move for a full-strength response — lower
them to get big stylized motion out of small movements, raise them if the avatar
feels twitchy.

The rest is conditioning. **Deadzone** is how much movement still counts as
holding still, which is what stops sensor noise from making the avatar shimmer.
**Max rate** is the speed limit that turns a tracking glitch into a short slide
instead of a pop — lowering it makes the avatar calmer and more forgiving.
**Smoothing** softens everything at the cost of a little delay.

### Response rig

The **Response rig** is the mapping itself, and there are two ways to edit it.

**Simplified** (the default) treats you as a head and a body. Six motions — the
head turns, tilts and nods; the body turns, sways and leans — laid out as a grid.
Each cell says how far one of those motions moves that part, in degrees. Reading
down the *Body turn* row tells you what makes the body turn: itself, or your head,
or both.

The last three rows are the **body shift**: instead of turning, they slide your
whole body sideways, up or forward. Rotation alone pivots you around a fixed
pelvis, which looks stiff — letting the hips actually travel a little is most of
what turns a lean into real weight. These are measured as a share of your
avatar's hip height rather than in degrees, so the same setting looks right on a
tall model and a small one.

Change a cell and the whole chain rescales together, keeping the shape the preset
gave it — the hips still move less than the chest, the falloff is preserved. Two
things follow along on their own: the arms keep counteracting the body by the same
proportion, and the head keeps counter-rotating so your gaze stays level. Those
counter-motions are the negative cells in the grid, so you can see and change them.

A tip for reading a preset: if the *Body turn* row is empty in its own column but
has a value under *Head turn*, you're looking at a head-driven preset — the body
is moving entirely because your head is.

**Per bone** opens the full table: every bone lists the drivers that move it and
how many degrees each contributes at full strength, in X / Y / Z.

A bone is in one of two modes. **Replace** means the bone is built entirely from
the drivers and tracking is discarded — that is what makes it glitch-proof, and
it is the right choice for the spine, neck, head and shoulders. **Add** keeps
your tracked motion and layers the rig's contribution on top, which is what the
arms use so your own gestures survive.

**You can move between them freely.** Switching carries your setup across
unchanged — your avatar will not so much as twitch. Going to *Per bone* writes out
exactly what the simplified view was producing, so you can start fine-tuning from
there; going back collapses to the section totals again.

**Lag** is a per-bone multiplier on Follow-through. The stock rig staggers it
down the chain — the hips trail furthest, the head barely at all — which is what
produces the whip-and-settle feel. You can add drivers to a bone, add bones that
the stock rig ignores (legs, for a full-body swaying idle), and reset any bone or
the whole rig back to stock at any time.

One nice side effect: because replace-mode bones are synthesized rather than
copied, they are driven even if your tracker never sends them. A face-only
tracker will move your entire body through this rig.

## Expression limits {#expression-limits}

Face tracking, lip sync and manually set expressions all land in the same frame,
and by default they simply add up. That is what produces the exaggerated or
outright broken faces you sometimes see: a full **joy** expression already
squints the eyes, so a blink stacked on top collapses the eyelids, and a
wide-open lip-sync vowel on top of a joy smile stretches the mouth past what the
model was built for.

The **Expression limits** behavior is a corrective pass that runs on the
finished expression frame, just before it reaches the avatar. Add it to an
avatar and it works immediately — the shipped defaults cover the common cases.

**Exclusive groups.** Expressions in a group cannot occur together. The strongest
one wins and the others fade out in proportion to how strong it is, so competing
emotions cross-fade instead of popping. By default all five emotion presets —
joy, angry, sad, relaxed and surprised — are in one group, so your avatar can
only be one thing at a time. *Normalise sum* is the gentler alternative: nothing
wins outright, but if the group's expressions add up past 1 they are all scaled
back until they fit.

**Emotion overlap.** An emotion already shows part of other shapes: on many
models a happy face has the mouth open and the eyes half closed. When face
tracking then opens the mouth on top, the two add up and the face breaks — the
teeth can come out through the chin. With emotion overlap on (the default), an
active emotion moves the tracked mouth shapes instead: they are shifted down by
what the emotion already shows of them. A closed tracked mouth cancels the
emotion's open mouth and leaves its smile; a fully open one gives the open
mouth back. Tracking decides how far the mouth is open, the emotion keeps its
smile and eyes, and every vowel still looks like itself. Every other shape —
a blink, say — may only add what the emotion doesn't show of it yet. How much
each emotion shows is measured from the avatar's model file, once, when the
behavior first runs, so there is nothing to calibrate. *Strength* scales the
effect down for all emotions. Below it, each emotion has its own row: its
spellings, and a slider for how much that emotion holds back — turn it down
to keep more of, say, the surprised open mouth (all five presets by default;
add your own custom emotion expressions as extra rows). The last list names
which shapes are shifted (the mouth-opening shapes and vowels by
default).

**Clamp rules.** While a driver expression is active, a set of target shapes is
capped into a reduced range. The two shipped rules both use joy as the driver:
one holds back the eye-close and blink shapes, the other the mouth-open shapes
and lip-sync vowels. *Threshold* is how strong the driver must be before the
rule does anything, and with *fade in with driver* on, the cap tightens
gradually as the driver grows rather than snapping on.

**Naming.** Names are matched case-insensitively, and `*` works as a wildcard —
`Fcl_MTH_*` catches every VRoid mouth morph in one entry. That is how one rule
set covers models that spell the same expression `happy`, `Joy` or
`Fcl_ALL_Joy`. A member row holds several names precisely because they are all
the *same* expression to your model; the add-field suggests the names your
loaded avatar actually exposes. A rule naming a shape your model doesn't have
simply does nothing.

**Raw JSON.** The whole rule set is editable as JSON at the bottom of the panel,
which is the quickest way to copy a tuned configuration from one avatar to
another. **Reset to defaults** puts the shipped rules back.

## Emotion detection {#emotion-detection}

The tracker's expression mapping turns face shapes into emotions with fixed
rules: a smile is a bit of **happy**, lowered brows a bit of **angry**. Those
rules know nothing about your face, cannot cover an emotion of your own, and
react to talking.

The **Emotion detection** behavior learns your face instead. You record a few
seconds of each emotion, and from then on the avatar shows them as strongly as
you do. While the behavior is on, it replaces the emotions it knows in the
finished expression frame; switch it off and the mapping's own rules apply
again. Everything else (blinking, mouth shapes, lip sync) is left alone.

**Calibration.** A calibration holds the recordings of your face as one tracker
sees it. It belongs to the project, so every avatar in it can use the same one.
A calibration recorded with one tracker does not fit another: the same face
reads differently through a webcam than through an iPhone. Make one per
tracker.

**Recording.** Start the tracker, then record in this order:

1. **Neutral**: your relaxed face.
2. **Neutral, talking**: the same while reading a sentence aloud. This teaches
   the behavior what speech alone does to your face, so talking is not mistaken
   for an emotion.
3. Each emotion: hold the expression and press **Record**. After a short
   countdown it records for three seconds.
4. Optionally each emotion again with **Record talking**. Worth doing for
   emotions that live in the mouth, such as a smile.

A green check marks what is recorded; click it to delete that recording. If an
emotion is flagged as barely different from neutral, or as reading on another
recording, record it again more distinctly.

**Emotions.** The list starts with the five standard expressions. Add your own,
and give each one or more expressions or morph targets of the avatar to drive.
The bar under an emotion shows how strongly it is being detected right now.

**Hold.** When your face does something that was never recorded (a yawn, a hand
in front of the mouth) or the tracker loses it, the behavior does not guess: it
holds the last emotions for a moment and then lets them fade out. *Sensitivity*
sets how unfamiliar the face has to be; *Hold* how long the emotions stay.

## Camera & microphone setup {#devices}

The **Media** window is where you choose which webcam and microphone vspark
uses. Open it from the toolbar; it can also run in a separate browser tab so
it stays active while you switch windows.

Its title bar shows what is running (lip sync, tracking, or that tracking
stopped). **−** folds the window down to its title bar. **✕**, or **Esc**
while you are working in the window, only hides it: the microphone and the
camera keep running until you stop them.

**Choosing devices.** Use the drop-down menus to pick the camera or
microphone you want. The list is populated the first time a capture session
starts. If a device doesn't appear, check that it is connected and not in use
by another app.

**Browser permissions.** Capture runs entirely in the browser — no plugin or
driver is needed. The first time you start tracking or lip sync, the browser
will ask for permission to access your camera or microphone. Grant access and
the device will be remembered for the current session. If you accidentally
denied permission, open your browser's site-settings page for vspark and reset
the permission, then reload.

**Calibration.** After starting tracking, use the behavior's **Calibration**
block (see [Calibration](topic:avatar#calibration)): it teaches vspark your
neutral posture and, for the arms, your reach, so the avatar lines up. For lip sync,
speaking a few vowels while the meter is visible lets the system learn your
voice levels.

### The Media button {#media-button}

The **Media** button in the top bar only shows while the project has a
**Lipsync** or **MediaPipe Tracking** behavior that is switched on: those are
the only things the Media window serves. Add one and the button comes back.

While the microphone or the camera runs, the button shows a **red dot**, even
when the window is hidden. The green outline still only means that the window
is open. Clicking the button then opens a small menu instead of the window:

- **Show window** / **Hide window** shows or hides the Media window.
- **Stop all** stops the microphone and the camera.

When nothing runs, clicking the button opens or hides the window straight
away. If you delete the last lip sync or tracking behavior while capture still
runs, the button stays until you stop it.

The red dot only covers the Media window of this browser tab. Capture that
runs on the separate Media page (the arrow next to the button) is not shown
here.

## API control {#api}

> **Advanced.** This behavior is intended for users who write scripts or use
> automation tools to control vspark externally.

The API control behavior exposes vspark's local HTTP API so that external
tools — scripts, stream-deck macros, or other software — can trigger
animations, set expressions, or adjust scene properties at runtime. You
configure the behavior once; the API is then available on the local network
at the port shown in the panel. Refer to the API reference (accessible from
the Help menu) for the full list of endpoints and payload formats.
