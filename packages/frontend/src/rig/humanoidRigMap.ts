/**
 * Guessing humanoid bone names for a skeleton that isn't a VRM (pure; no
 * three.js). A plain glTF/GLB carries only its rig's own bone names, so the
 * bone picker reads them and maps the common naming schemes onto the VRM
 * humanoid names it uses everywhere else:
 *
 * - Mixamo: `mixamorig:Hips`, `mixamorig:LeftArm`, `mixamorig:LeftHandIndex1`
 *   (also `mixamorig1:` / `mixamorig_` or no prefix at all)
 * - Unreal: `pelvis`, `spine_01`, `clavicle_l`, `upperarm_l`, `lowerarm_l`,
 *   `hand_l`, `thigh_l`, `calf_l`, `foot_l`, `ball_l`, `index_01_l`
 * - Blender Rigify / metarig: `spine` … `spine.006`, `upper_arm.L`,
 *   `forearm.L`, `hand.L`, `thigh.L`, `shin.L`, `f_index.01.L`
 *   (`DEF-` deform bones too; `ORG-`/`MCH-`/IK/FK helpers are skipped)
 * - and look-alikes (VRoid's `J_Bip_L_UpperArm`, 3ds Max `Bip01 L Thigh`).
 *
 * Names are split into words (separators, camelCase, letter/digit borders),
 * a side word (`l`, `left`, …) is taken out, and the rest is looked up. A rig
 * counts as humanoid only when the core bones map; otherwise no bone gets a
 * humanoid name and the picker offers the rig's own bones only.
 */

/** The prefix of a stored bone attachment that names a rig bone by its own
 *  name rather than a humanoid one (`raw:Tail_03`). No humanoid name has a
 *  colon, so the two never collide. */
export const RAW_BONE_PREFIX = 'raw:';

/** The stored reference for a rig bone by its own name. */
export const rawBoneRef = (name: string) => `${RAW_BONE_PREFIX}${name}`;

/** The rig bone name in a `raw:` reference, else null (a humanoid name). */
export function rawBoneName(ref: string): string | null {
  return ref.startsWith(RAW_BONE_PREFIX)
    ? ref.slice(RAW_BONE_PREFIX.length)
    : null;
}

/** VRM 0.x thumb names → VRM 1.0 (three-vrm renames them the same way at
 *  load; an asset's upload metadata still carries the 0.x names). */
const VRM0_THUMB: Record<string, string> = {
  leftThumbProximal: 'leftThumbMetacarpal',
  leftThumbIntermediate: 'leftThumbProximal',
  rightThumbProximal: 'rightThumbMetacarpal',
  rightThumbIntermediate: 'rightThumbProximal',
};

/** A humanoid bone list as VRM 1.0 names: a VRM 0.x list (it has a
 *  `…ThumbIntermediate`) gets its thumb names moved up one. */
export function vrm1BoneNames(bones: readonly string[]): string[] {
  if (!bones.some((b) => /ThumbIntermediate$/.test(b))) return [...bones];
  return bones.map((b) => VRM0_THUMB[b] ?? b);
}

/** A stored humanoid name as VRM 1.0: `…ThumbIntermediate` only exists in
 *  VRM 0.x, where it is the 1.0 `…ThumbProximal`. */
export function vrm1BoneName(bone: string): string {
  return bone.endsWith('ThumbIntermediate')
    ? bone.replace(/ThumbIntermediate$/, 'ThumbProximal')
    : bone;
}

/** Split a bone name into lowercase words: separators, `:` namespaces,
 *  camelCase humps and letter/digit borders. */
export function tokenizeBoneName(name: string): string[] {
  return name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[\s:._\-|]+/)
    .filter(Boolean);
}

/** Leading words that only say "this is a bone of rig X". */
const PREFIX_WORDS = new Set([
  'mixamorig',
  'bip',
  'j',
  'def',
  'b',
  'bn',
  'bone',
  'armature',
  'rig',
  'skeleton',
  'cc',
  'base',
  'c',
]);

/** Words that mark a helper bone (control, IK/FK, twist, end…), never the
 *  bone itself. */
const HELPER_WORDS = new Set([
  'ik',
  'fk',
  'mch',
  'org',
  'wgt',
  'vis',
  'ctrl',
  'ctl',
  'control',
  'twist',
  'roll',
  'pole',
  'target',
  'tweak',
  'parent',
  'pivot',
  'socket',
  'prop',
  'end',
  'nub',
  'top',
  'tip',
  'helper',
  'corrective',
  'metacarpal',
  'meta',
  'goal',
  'effector',
  'root',
]);

type Side = 'left' | 'right';
const SIDE_WORDS: Record<string, Side> = {
  l: 'left',
  left: 'left',
  r: 'right',
  right: 'right',
};

/** Body part (side-less) of a word sequence, for limbs and the centre. */
const PARTS: Record<string, string> = {
  hips: 'hips',
  pelvis: 'hips',
  spine: 'spine',
  chest: 'chest',
  upperchest: 'upperChest',
  neck: 'neck',
  head: 'head',
  jaw: 'jaw',
  eye: 'Eye',
  shoulder: 'Shoulder',
  clavicle: 'Shoulder',
  collar: 'Shoulder',
  collarbone: 'Shoulder',
  arm: 'UpperArm',
  upperarm: 'UpperArm',
  uparm: 'UpperArm',
  forearm: 'LowerArm',
  lowerarm: 'LowerArm',
  hand: 'Hand',
  wrist: 'Hand',
  upleg: 'UpperLeg',
  upperleg: 'UpperLeg',
  thigh: 'UpperLeg',
  leg: 'LowerLeg',
  lowerleg: 'LowerLeg',
  calf: 'LowerLeg',
  shin: 'LowerLeg',
  foot: 'Foot',
  ankle: 'Foot',
  toe: 'Toes',
  toes: 'Toes',
  toebase: 'Toes',
  ball: 'Toes',
};

const FINGERS: Record<string, string> = {
  thumb: 'Thumb',
  index: 'Index',
  middle: 'Middle',
  ring: 'Ring',
  little: 'Little',
  pinky: 'Little',
  pinkie: 'Little',
};
/** Segment names by rank (0 = nearest the palm). */
const THUMB_SEGMENTS = ['Metacarpal', 'Proximal', 'Distal'];
const FINGER_SEGMENTS = ['Proximal', 'Intermediate', 'Distal'];

/** What one bone name says about itself. `part` is side-less for paired
 *  parts (`UpperArm`, `Eye`, finger `Index`). */
export interface BoneNameInfo {
  part: string;
  side: Side | null;
  /** The number in the name (`spine_02` → 2), null when it has none. */
  n: number | null;
  finger: boolean;
  /** A Rigify `DEF-` deform bone. */
  deform: boolean;
}

/** Read one bone name; null for helpers and names that mean nothing here. */
export function classifyBoneName(name: string): BoneNameInfo | null {
  let words = tokenizeBoneName(name);
  // Rigify generated rigs: only DEF- bones deform; ORG-/MCH- are helpers.
  const deform = words[0] === 'def';
  // Leading rig prefixes, each with the number that may follow it
  // (`mixamorig1`, `Bip01`).
  while (words.length > 1 && PREFIX_WORDS.has(words[0]!)) {
    words = words.slice(1);
    if (words.length > 1 && /^\d+$/.test(words[0]!)) words = words.slice(1);
  }
  if (words.some((w) => HELPER_WORDS.has(w))) return null;
  let side: Side | null = null;
  const rest: string[] = [];
  for (const w of words) {
    const s = SIDE_WORDS[w];
    if (s) {
      if (side && side !== s) return null;
      side = s;
    } else rest.push(w);
  }
  const nums = rest.filter((w) => /^\d+$/.test(w));
  const alpha = rest.filter((w) => !/^\d+$/.test(w));
  if (nums.length > 1) return null;
  const n = nums.length ? Number(nums[0]) : null;
  const fingerWord = alpha.find((w) => FINGERS[w]);
  if (fingerWord) {
    // "LeftHandIndex1", "f_index.01.L", "IndexFinger1_L": the finger word
    // plus at most "hand" / "f" / "finger".
    const others = alpha.filter((w) => w !== fingerWord);
    if (!others.every((w) => w === 'hand' || w === 'f' || w === 'finger'))
      return null;
    if (!side || n === null) return null;
    return { part: FINGERS[fingerWord]!, side, n, finger: true, deform };
  }
  const part = PARTS[alpha.join('')];
  if (!part) return null;
  const paired = part[0] === part[0]!.toUpperCase();
  if (paired !== !!side) return null;
  return { part, side, n, finger: false, deform };
}

interface Candidate {
  index: number;
  info: BoneNameInfo;
}

/** The core bones a rig needs before its humanoid guess is trusted. */
export const HUMANOID_CORE = [
  'hips',
  'spine',
  'head',
  'leftUpperArm',
  'rightUpperArm',
  'leftUpperLeg',
  'rightUpperLeg',
] as const;

const sideName = (side: Side | null, part: string) =>
  side ? `${side}${part}` : part;

/** Pick the best of several bones that claim the same part: deform bones,
 *  then the one without a number (or the lowest), then the first in rig
 *  order. */
function best(cands: Candidate[]): Candidate {
  return [...cands].sort(
    (a, b) =>
      Number(b.info.deform) - Number(a.info.deform) ||
      (a.info.n ?? -1) - (b.info.n ?? -1) ||
      a.index - b.index
  )[0]!;
}

/**
 * Humanoid names for a non-VRM rig's bones, by bone index (`names` in rig
 * order, parents before children). Empty when the rig doesn't look humanoid
 * (see {@link HUMANOID_CORE}): then no bone is given a humanoid name.
 */
export function mapHumanoidRig(names: readonly string[]): Map<number, string> {
  const byPart = new Map<string, Candidate[]>();
  const spine: Candidate[] = [];
  const fingers = new Map<string, Candidate[]>();
  names.forEach((name, index) => {
    const info = classifyBoneName(name);
    if (!info) return;
    const c = { index, info };
    if (info.finger) {
      const key = sideName(info.side, info.part);
      fingers.set(key, [...(fingers.get(key) ?? []), c]);
    } else if (info.part === 'spine') spine.push(c);
    else {
      const key = sideName(info.side, info.part);
      byPart.set(key, [...(byPart.get(key) ?? []), c]);
    }
  });

  const out = new Map<string, number>();
  for (const [key, cands] of byPart) out.set(key, best(cands).index);

  // The spine chain: one bone per distinct number (a bare "spine" first).
  // Mixamo: Spine, Spine1, Spine2; Unreal: spine_01…; Rigify: spine
  // (= hips) … spine.006 (= head) when the rig names no hips (its chain
  // wins over any "head"/"neck" control bones).
  const steps = new Map<number, Candidate[]>();
  for (const c of spine) {
    const k = c.info.n ?? -1;
    steps.set(k, [...(steps.get(k) ?? []), c]);
  }
  const chain = [...steps.keys()]
    .sort((a, b) => a - b)
    .map((k) => best(steps.get(k)!).index);
  const rigify =
    !out.has('hips') && steps.has(-1) && steps.has(4) && steps.has(6);
  if (rigify) {
    const at = (k: number) => best(steps.get(k)!).index;
    out.set('hips', at(-1));
    const rigifyChain: Array<[number, string]> = [
      [1, 'spine'],
      [2, 'chest'],
      [3, 'upperChest'],
      [4, 'neck'],
      [6, 'head'],
    ];
    for (const [k, h] of rigifyChain) if (steps.has(k)) out.set(h, at(k));
  } else {
    const slots = ['spine', 'chest', 'upperChest'].filter((s) => !out.has(s));
    chain.slice(0, slots.length).forEach((i, j) => out.set(slots[j]!, i));
  }

  // Fingers: segments ranked by their number, from the palm out.
  for (const [key, cands] of fingers) {
    const segs = key.endsWith('Thumb') ? THUMB_SEGMENTS : FINGER_SEGMENTS;
    const byN = new Map<number, Candidate[]>();
    for (const c of cands)
      byN.set(c.info.n!, [...(byN.get(c.info.n!) ?? []), c]);
    [...byN.keys()]
      .sort((a, b) => a - b)
      .slice(0, 3)
      .forEach((k, rank) =>
        out.set(`${key}${segs[rank]}`, best(byN.get(k)!).index)
      );
  }

  if (!HUMANOID_CORE.every((b) => out.has(b))) return new Map();
  const result = new Map<number, string>();
  for (const [bone, index] of out)
    if (!result.has(index)) result.set(index, bone);
  return result;
}
