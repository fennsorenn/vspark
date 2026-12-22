/**
 * VMC / RhyLive / motiontracker datagrams → bone rotations, ARKit weights
 * and a motion signal. Moved out of VmcManager (2026-12-22) when the
 * `vmc_packet_source` node took over its port.
 */
import { ARKIT_SHAPES } from '../signal/nodes/arkit_vrm_mapper.js';

const ARKIT_SHAPE_SET: ReadonlySet<string> = new Set(ARKIT_SHAPES);

// ---------- Minimal OSC parser ----------

type OscArg = string | number;
interface OscMsg {
  address: string;
  args: OscArg[];
}

function readOscString(buf: Buffer, off: number): [string, number] {
  let end = off;
  while (end < buf.length && buf[end] !== 0) end++;
  return [
    buf.toString('utf8', off, end),
    off + Math.ceil((end - off + 1) / 4) * 4,
  ];
}

function parseMsg(buf: Buffer, off: number): [OscMsg | null, number] {
  try {
    if (buf[off] !== 0x2f) return [null, off];
    const [address, off1] = readOscString(buf, off);
    const [typeTags, off2] = readOscString(buf, off1);
    let cur = off2;
    const args: OscArg[] = [];
    for (let i = 1; i < typeTags.length; i++) {
      switch (typeTags[i]) {
        case 'f':
          args.push(buf.readFloatBE(cur));
          cur += 4;
          break;
        case 'i':
          args.push(buf.readInt32BE(cur));
          cur += 4;
          break;
        case 'd':
          args.push(buf.readDoubleBE(cur));
          cur += 8;
          break;
        case 'h':
          cur += 8;
          break; // int64 — skip, not representable
        case 'b':
          cur += 4 + Math.ceil(buf.readUInt32BE(cur) / 4) * 4;
          break; // blob — skip
        case 's': {
          const [s, next] = readOscString(buf, cur);
          args.push(s);
          cur = next;
          break;
        }
        case 'T':
          args.push(1);
          break;
        case 'F':
          args.push(0);
          break;
        case 'N':
          break;
        default:
          // Unknown type tag — we can't know the size, so bail on this message only.
          console.warn(
            `[VMC] Unknown OSC type tag '${typeTags[i]}' in ${address}, skipping message`
          );
          return [null, off];
      }
    }
    return [{ address, args }, cur];
  } catch {
    return [null, off];
  }
}

export function parsePacket(buf: Buffer): OscMsg[] {
  const msgs: OscMsg[] = [];
  if (buf.length >= 16 && buf.toString('utf8', 0, 8) === '#bundle\0') {
    let off = 16;
    while (off + 4 <= buf.length) {
      const size = buf.readUInt32BE(off);
      off += 4;
      if (size === 0 || off + size > buf.length) break;
      const [msg] = parseMsg(buf, off);
      if (msg) msgs.push(msg);
      off += size;
    }
    return msgs;
  }
  let off = 0;
  while (off < buf.length) {
    const [msg, next] = parseMsg(buf, off);
    if (!msg || next <= off) break;
    msgs.push(msg);
    off = next;
  }
  return msgs;
}

// RhyLive /Body bone order = Unity HumanBodyBones enum (0..54)
export const RHYLIVE_BONES = [
  'Hips',
  'LeftUpperLeg',
  'RightUpperLeg',
  'LeftLowerLeg',
  'RightLowerLeg', // 0-4
  'LeftFoot',
  'RightFoot',
  'Spine',
  'Chest',
  'Neck',
  'Head', // 5-10
  'LeftShoulder',
  'RightShoulder',
  'LeftUpperArm',
  'RightUpperArm', // 11-14
  'LeftLowerArm',
  'RightLowerArm',
  'LeftHand',
  'RightHand', // 15-18
  'LeftToes',
  'RightToes',
  'LeftEye',
  'RightEye',
  'Jaw', // 19-23
  'LeftThumbProximal',
  'LeftThumbIntermediate',
  'LeftThumbDistal', // 24-26
  'LeftIndexProximal',
  'LeftIndexIntermediate',
  'LeftIndexDistal', // 27-29
  'LeftMiddleProximal',
  'LeftMiddleIntermediate',
  'LeftMiddleDistal', // 30-32
  'LeftRingProximal',
  'LeftRingIntermediate',
  'LeftRingDistal', // 33-35
  'LeftLittleProximal',
  'LeftLittleIntermediate',
  'LeftLittleDistal', // 36-38
  'RightThumbProximal',
  'RightThumbIntermediate',
  'RightThumbDistal', // 39-41
  'RightIndexProximal',
  'RightIndexIntermediate',
  'RightIndexDistal', // 42-44
  'RightMiddleProximal',
  'RightMiddleIntermediate',
  'RightMiddleDistal', // 45-47
  'RightRingProximal',
  'RightRingIntermediate',
  'RightRingDistal', // 48-50
  'RightLittleProximal',
  'RightLittleIntermediate',
  'RightLittleDistal', // 51-53
  'UpperChest', // 54
];

/** One datagram, read. `motion`: whether the sender's own signal says a body
 *  is moving ('moving'), held still ('still'), or nothing about it. */
export interface VmcFrame {
  bones: Record<string, [number, number, number, number]>;
  arkit: Record<string, number>;
  motion?: 'moving' | 'still';
}

/** Below this summed /Body change between two frames the body counts as still. */
const BODY_MOTION_THRESHOLD = 0.001;

/** Reads a stream of VMC datagrams. Stateful: /Body motion is a difference to
 *  the previous frame, and /VMC/Ext/Blend/Val waits for /VMC/Ext/Blend/Apply. */
export class VmcPacketReader {
  private prevBodyArgs: number[] = [];
  private pendingBlend: Record<string, number> = {};

  read(buf: Buffer): VmcFrame {
    const out: VmcFrame = { bones: {}, arkit: {} };
    for (const msg of parsePacket(buf)) {
      if (msg.address === '/VMC/Ext/Bone/Pos' && msg.args.length >= 8) {
        out.bones[msg.args[0] as string] = [
          msg.args[4] as number,
          msg.args[5] as number,
          msg.args[6] as number,
          msg.args[7] as number,
        ];
      } else if (msg.address === '/Body' && msg.args.length >= 220) {
        // RhyLive: a frame that differs from the last is a moving body. The
        // first frame only primes the comparison.
        const cur = msg.args as number[];
        if (this.prevBodyArgs.length === cur.length) {
          let diff = 0;
          for (let i = 0; i < cur.length; i++)
            diff += Math.abs(cur[i] - this.prevBodyArgs[i]);
          out.motion = diff > BODY_MOTION_THRESHOLD ? 'moving' : 'still';
        }
        this.prevBodyArgs = cur.slice();
        for (let i = 0; i < RHYLIVE_BONES.length; i++) {
          out.bones[RHYLIVE_BONES[i]] = [
            cur[i * 4],
            cur[i * 4 + 1],
            cur[i * 4 + 2],
            cur[i * 4 + 3],
          ];
        }
      } else if (msg.address === '/MT/Present' && msg.args.length >= 1) {
        // motiontracker's presence flag (Learned Tracking): a body is in view.
        // Plain /VMC/Ext/Bone/Pos carries no such signal.
        out.motion = msg.args[0] === 1 ? 'moving' : 'still';
      } else if (msg.address === '/VMC/Ext/Blend/Val' && msg.args.length >= 2) {
        // Standard VMC blendshapes, applied on /VMC/Ext/Blend/Apply. Only
        // ARKit names ("perfect sync") feed the ARKit chain.
        const name = msg.args[0] as string;
        if (ARKIT_SHAPE_SET.has(name))
          this.pendingBlend[name] = msg.args[1] as number;
      } else if (msg.address === '/VMC/Ext/Blend/Apply') {
        Object.assign(out.arkit, this.pendingBlend);
        this.pendingBlend = {};
      } else if (msg.address === '/Face' && msg.args.length >= 52) {
        for (let i = 0; i < ARKIT_SHAPES.length && i < msg.args.length; i++)
          out.arkit[ARKIT_SHAPES[i]] = msg.args[i] as number;
      }
    }
    return out;
  }
}
