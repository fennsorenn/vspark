// Electron main process: one hidden-from-taskbar, off-screen, transparent window
// per compose scene that has "OBS window capture" enabled. OBS captures them with
// Window Capture, which (unlike Browser Sources) is not starved by a fullscreen game.
//
// Protocol (from the vspark backend, over the Node IPC channel — stdin reads EOF
// immediately in Electron's main process on Windows):
//   { "windows": [{ "id", "url", "width", "height", "title" }] }
// Each message is the full desired set; windows are created/updated/closed to match.
// Back to the backend: { "opened": id } once a new window is shown.
// When the channel disconnects (backend gone) the process exits, so it never
// outlives the server.
const { app, BrowserWindow } = require('electron');
const { moveToOtherDesktop } = require('./x11.cjs');

// Linux on X11: OBS's X11 window capture only sees windows the window manager
// manages, and those can't be parked off-screen (GNOME pulls them back). So
// there the windows are managed (focusable), stay on screen and live on a
// workspace the user isn't on (x11.cjs). Elsewhere they are unmanaged-style
// (non-focusable) and parked off-screen.
const LINUX_X11 =
  process.platform === 'linux' &&
  process.env.XDG_SESSION_TYPE !== 'wayland' &&
  !process.env.WAYLAND_DISPLAY;

// WM_CLASS on Linux, which OBS's X11 capture matches along with the title.
// Must equal OUTPUT_WINDOW_X11_CLASS in the backend (output_window/manager.ts).
if (process.platform === 'linux') app.setDesktopName('vspark-output.desktop');

// Keep rendering at full rate while covered by a game, unfocused or off-screen.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

// Linux on X11: a window on a workspace the user isn't on is "iconic" and on
// no monitor, and Chromium's GPU vsync wait for it returns only about once a
// second: a lone output window drew 1 fps (GNOME/Xorg, Electron 44,
// 2026-12-14). Two windows that both keep drawing happened to hold each other
// at full rate, so it showed only once one stopped (off-air cap of 0). Without
// vsync Chromium paces frames with its own 60 Hz timer; nobody looks at these
// windows directly and OBS reads them on its own schedule, so vsync buys nothing.
if (LINUX_X11) app.commandLine.appendSwitch('disable-gpu-vsync');

// Windows live far outside every monitor. Windows' capture API still delivers
// their frames; it cannot capture *minimized* windows, so they are never minimized.
const PARK_X = 20000;
const PARK_Y = 20000;
const PARK_STEP = 2400;

/** @type {Map<string, { win: BrowserWindow, spec: any, slot: number }>} */
const windows = new Map();

const log = (...a) => process.stdout.write(`[output-window] ${a.join(' ')}\n`);

function freeSlot() {
  const used = new Set([...windows.values()].map((w) => w.slot));
  let s = 0;
  while (used.has(s)) s++;
  return s;
}

async function place(entry) {
  const { win, spec, slot } = entry;
  if (LINUX_X11) {
    win.setPosition(0, 0);
    win.setContentSize(spec.width, spec.height);
    return;
  }
  // Size while on a monitor: sizing a window that sits off every monitor gets
  // mis-measured (+16/+8 px). It is still hidden here, so nothing flashes.
  win.setPosition(0, 0);
  win.setContentSize(spec.width, spec.height);
  win.setPosition(PARK_X, PARK_Y + slot * PARK_STEP);
  win.setContentSize(spec.width, spec.height);
}

async function create(spec) {
  const win = new BrowserWindow({
    x: 0,
    y: 0,
    width: spec.width,
    height: spec.height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    skipTaskbar: true,
    enableLargerThanScreen: true,
    focusable: LINUX_X11,
    title: spec.title,
    webPreferences: { backgroundThrottling: false },
  });
  // OBS finds the window by title; keep ours instead of the page's <title>.
  win.on('page-title-updated', (e) => e.preventDefault());
  const entry = { win, spec, slot: freeSlot() };
  windows.set(spec.id, entry);
  await place(entry);
  win.loadURL(spec.url).catch((e) => log('load failed', spec.id, e.message));
  await show(entry);
  // The backend asks OBS to look for the window now (obs/windowCapture.ts):
  // OBS's X11 capture does not find a new window while its source is off air.
  process.send?.({ opened: spec.id });
  log(
    'opened',
    spec.id,
    `${spec.width}x${spec.height}`,
    JSON.stringify(spec.title)
  );
}

/** Show without focus; on Linux X11 on a workspace the user isn't on —
 *  set before mapping (no flash), and asked for again after. */
async function show(entry) {
  if (LINUX_X11) await toOtherWorkspace(entry, false);
  entry.win.showInactive();
  if (LINUX_X11) await toOtherWorkspace(entry, true);
}

async function toOtherWorkspace(entry, mapped) {
  try {
    const xid = entry.win.getNativeWindowHandle().readUInt32LE(0);
    const ws = await moveToOtherDesktop(xid, mapped);
    if (ws === null && mapped)
      log(
        'only one workspace: window',
        entry.spec.id,
        'stays on the current one, visible'
      );
  } catch (e) {
    if (mapped)
      log(
        'could not move window',
        entry.spec.id,
        'to another workspace:',
        e.message
      );
  }
}

async function update(entry, spec) {
  const prev = entry.spec;
  entry.spec = spec;
  if (prev.title !== spec.title) entry.win.setTitle(spec.title);
  if (prev.width !== spec.width || prev.height !== spec.height) {
    entry.win.hide();
    await place(entry);
    await show(entry);
  }
  if (prev.url !== spec.url) entry.win.loadURL(spec.url).catch(() => {});
}

async function sync(specs) {
  const wanted = new Map(specs.map((s) => [s.id, s]));
  for (const [id, entry] of windows) {
    if (!wanted.has(id)) {
      entry.win.destroy();
      windows.delete(id);
      log('closed', id);
    }
  }
  for (const spec of specs) {
    const entry = windows.get(spec.id);
    if (entry) await update(entry, spec);
    else await create(spec);
  }
}

app.on('window-all-closed', () => {
  // Stay alive with zero windows; the backend decides when we exit.
});

app.whenReady().then(() => {
  if (typeof process.send !== 'function') {
    log('no IPC channel — must be started by the vspark backend');
    app.quit();
    return;
  }
  let queue = Promise.resolve();
  process.on('message', (msg) => {
    if (!msg || !Array.isArray(msg.windows)) return;
    queue = queue
      .then(() => sync(msg.windows))
      .catch((e) => log('sync failed', e.message));
  });
  process.on('disconnect', () => app.quit());
  log('ready');
});
