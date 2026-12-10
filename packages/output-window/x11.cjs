// Minimal X11 protocol client: just enough to move a window to another
// workspace (EWMH `_NET_WM_DESKTOP`). Electron has no API for it.
//
// Why: on Linux, OBS's X11 window capture (xcomposite_input) only finds
// windows the window manager manages (`_NET_CLIENT_LIST`), and a managed
// window can't be parked off-screen — GNOME/mutter pulls it back. A window on
// a workspace the user isn't on stays mapped and keeps rendering, so OBS can
// capture it while nobody sees it (tested with GNOME + OBS 32.2, 2026-12-10).
//
// Hand-written over the X server's local socket (no dependency), like the
// obs-websocket client. Only local displays (`:N`) with MIT-MAGIC-COOKIE-1 or
// no auth; anything else reports an error and the window just stays visible.
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const pad4 = (n) => (4 - (n % 4)) % 4;

/** Parse DISPLAY ":1" / ":1.0" / "unix:1" → display number, or null for TCP. */
function localDisplayNumber(display) {
  const m = /^(?:unix)?:(\d+)(?:\.\d+)?$/.exec(display || '');
  return m ? m[1] : null;
}

/** The MIT-MAGIC-COOKIE-1 for this display from the Xauthority file. */
function readCookie(displayNum) {
  const file = process.env.XAUTHORITY || path.join(os.homedir(), '.Xauthority');
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch {
    return null;
  }
  const host = os.hostname();
  let o = 0;
  const str = () => {
    const len = buf.readUInt16BE(o);
    const s = buf.subarray(o + 2, o + 2 + len);
    o += 2 + len;
    return s;
  };
  while (o + 2 <= buf.length) {
    const family = buf.readUInt16BE(o);
    o += 2;
    const address = str().toString('latin1');
    const number = str().toString('latin1');
    const name = str().toString('latin1');
    const data = str();
    const hostOk = family === 0xffff || (family === 256 && address === host);
    if (hostOk && (number === '' || number === displayNum) && name === 'MIT-MAGIC-COOKIE-1')
      return data;
  }
  return null;
}

/** One connection. Replies and errors are matched to requests by sequence
 *  number; an error for a request without a reply is only remembered. */
class X11 {
  constructor(sock) {
    this.sock = sock;
    this.buf = Buffer.alloc(0);
    this.seq = 0;
    this.pending = new Map();
    this.setupWaiter = null;
    this.lastError = null;
    sock.on('data', (d) => {
      this.buf = Buffer.concat([this.buf, d]);
      this._pump();
    });
    sock.on('error', (e) => this._failAll(e));
    sock.on('close', () => this._failAll(new Error('X11 connection closed')));
  }

  _failAll(e) {
    if (this.setupWaiter) this.setupWaiter.reject(e);
    this.setupWaiter = null;
    for (const w of this.pending.values()) w.reject(e);
    this.pending.clear();
  }

  _pump() {
    if (this.setupWaiter) {
      if (this.buf.length < 8) return;
      const total = 8 + this.buf.readUInt16LE(6) * 4;
      if (this.buf.length < total) return;
      const msg = this.buf.subarray(0, total);
      this.buf = this.buf.subarray(total);
      const w = this.setupWaiter;
      this.setupWaiter = null;
      w.resolve(msg);
    }
    while (this.buf.length >= 32) {
      const code = this.buf[0];
      const total = code === 1 ? 32 + this.buf.readUInt32LE(4) * 4 : 32;
      if (this.buf.length < total) return;
      const msg = this.buf.subarray(0, total);
      this.buf = this.buf.subarray(total);
      if (code > 1) continue; // an event: not ours to handle
      const seq = msg.readUInt16LE(2);
      const w = this.pending.get(seq);
      if (code === 0) {
        const err = new Error(`X11 error ${msg[1]} (request ${msg[10]})`);
        if (w) {
          this.pending.delete(seq);
          w.reject(err);
        } else this.lastError = err;
      } else if (w) {
        this.pending.delete(seq);
        w.resolve(msg);
      }
    }
  }

  async setup(cookie) {
    const name = cookie ? Buffer.from('MIT-MAGIC-COOKIE-1') : Buffer.alloc(0);
    const data = cookie || Buffer.alloc(0);
    const head = Buffer.alloc(12);
    head[0] = 0x6c; // little-endian
    head.writeUInt16LE(11, 2);
    head.writeUInt16LE(0, 4);
    head.writeUInt16LE(name.length, 6);
    head.writeUInt16LE(data.length, 8);
    const p = new Promise((resolve, reject) => {
      this.setupWaiter = { resolve, reject };
    });
    this.sock.write(
      Buffer.concat([head, name, Buffer.alloc(pad4(name.length)), data, Buffer.alloc(pad4(data.length))])
    );
    const r = await p;
    if (r[0] !== 1) {
      const reason = r.subarray(8, 8 + r[1]).toString('latin1');
      throw new Error(`X11 setup refused: ${reason || r[0]}`);
    }
    // Fixed part is 32 bytes after the 8-byte header; then vendor, formats,
    // and the first screen, whose first field is the root window.
    const vendorLen = r.readUInt16LE(24);
    const formats = r[29];
    const screenAt = 40 + vendorLen + pad4(vendorLen) + formats * 8;
    this.root = r.readUInt32LE(screenAt);
  }

  /** Send one request; with `reply`, resolve with its reply. */
  _request(buf, reply) {
    this.seq = (this.seq + 1) & 0xffff;
    const seq = this.seq;
    const p = reply
      ? new Promise((resolve, reject) => this.pending.set(seq, { resolve, reject }))
      : null;
    this.sock.write(buf);
    return p;
  }

  async internAtom(name) {
    const n = Buffer.from(name, 'latin1');
    const req = Buffer.alloc(8 + n.length + pad4(n.length));
    req[0] = 16; // InternAtom
    req[1] = 0; // only-if-exists: no
    req.writeUInt16LE(req.length / 4, 2);
    req.writeUInt16LE(n.length, 4);
    n.copy(req, 8);
    return (await this._request(req, true)).readUInt32LE(8);
  }

  /** A CARDINAL (32-bit) property's first value, or null. */
  async getCardinal(window, atom) {
    const req = Buffer.alloc(24);
    req[0] = 20; // GetProperty
    req[1] = 0; // delete: no
    req.writeUInt16LE(6, 2);
    req.writeUInt32LE(window, 4);
    req.writeUInt32LE(atom, 8);
    req.writeUInt32LE(0, 12); // AnyPropertyType
    req.writeUInt32LE(0, 16);
    req.writeUInt32LE(1, 20);
    const r = await this._request(req, true);
    return r[1] === 32 && r.readUInt32LE(16) >= 1 ? r.readUInt32LE(32) : null;
  }

  /** Set a CARDINAL property (before mapping: the WM reads it on map). */
  setCardinal(window, atom, value) {
    const req = Buffer.alloc(28);
    req[0] = 18; // ChangeProperty
    req[1] = 0; // Replace
    req.writeUInt16LE(7, 2);
    req.writeUInt32LE(window, 4);
    req.writeUInt32LE(atom, 8);
    req.writeUInt32LE(6, 12); // CARDINAL
    req[16] = 32;
    req.writeUInt32LE(1, 20);
    req.writeUInt32LE(value >>> 0, 24);
    this._request(req, false);
  }

  /** EWMH client message to the root window (for a mapped window). */
  sendClientMessage(window, type, data) {
    const req = Buffer.alloc(44);
    req[0] = 25; // SendEvent
    req[1] = 0; // propagate: no
    req.writeUInt16LE(11, 2);
    req.writeUInt32LE(this.root, 4);
    req.writeUInt32LE(0x180000, 8); // SubstructureNotify | SubstructureRedirect
    req[12] = 33; // ClientMessage
    req[13] = 32; // format
    req.writeUInt32LE(window, 16);
    req.writeUInt32LE(type, 20);
    data.forEach((v, i) => req.writeUInt32LE(v >>> 0, 24 + i * 4));
    this._request(req, false);
  }

  /** Round trip, so everything sent before has been processed; rejects
   *  with an error one of those requests caused. */
  async sync() {
    this.lastError = null;
    await this.getCardinal(this.root, 1 /* any atom will do */);
    if (this.lastError) throw this.lastError;
  }

  close() {
    this.sock.destroy();
  }
}

let conn = null;

async function connection() {
  if (conn) return conn;
  const num = localDisplayNumber(process.env.DISPLAY);
  if (num === null) throw new Error(`DISPLAY ${process.env.DISPLAY || '(unset)'} is not a local X display`);
  const sock = net.createConnection(`/tmp/.X11-unix/X${num}`);
  await new Promise((resolve, reject) => {
    sock.once('connect', resolve);
    sock.once('error', reject);
  });
  const x = new X11(sock);
  await x.setup(readCookie(num));
  const atoms = {};
  for (const a of ['_NET_WM_DESKTOP', '_NET_CURRENT_DESKTOP', '_NET_NUMBER_OF_DESKTOPS'])
    atoms[a] = await x.internAtom(a);
  x.atoms = atoms;
  sock.on('close', () => {
    if (conn === x) conn = null;
  });
  conn = x;
  return x;
}

/**
 * A workspace the user isn't on: the last one (with GNOME's dynamic
 * workspaces it is the empty spare), else the first. Null with only one.
 */
async function otherDesktop(x) {
  const count = await x.getCardinal(x.root, x.atoms._NET_NUMBER_OF_DESKTOPS);
  const current = (await x.getCardinal(x.root, x.atoms._NET_CURRENT_DESKTOP)) ?? 0;
  if (!count || count < 2) return null;
  return current === count - 1 ? 0 : count - 1;
}

/**
 * Put an X11 window on a workspace the user isn't on. Call before showing it
 * (sets the property the WM reads on map) and again after (asks the WM to
 * move it). Resolves to the workspace index, or null when there is no other
 * workspace; rejects when X11 can't be reached.
 */
async function moveToOtherDesktop(xid, mapped) {
  const x = await connection();
  const target = await otherDesktop(x);
  if (target === null) return null;
  if (mapped) x.sendClientMessage(xid, x.atoms._NET_WM_DESKTOP, [target, 2, 0, 0, 0]);
  else x.setCardinal(xid, x.atoms._NET_WM_DESKTOP, target);
  await x.sync();
  return target;
}

module.exports = { moveToOtherDesktop, localDisplayNumber, readCookie };
