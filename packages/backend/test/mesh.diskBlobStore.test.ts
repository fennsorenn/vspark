/**
 * The backend's disk-backed mesh blob store (streaming blobs).
 */
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSha256 } from '@fennsorenn/mesh';
import {
  DiskBlobStore,
  nodeSha256,
  removeStaleBlobDirs,
} from '../src/mesh/diskBlobStore.js';

const dir = () => join(mkdtempSync(join(tmpdir(), 'vspark-blobs-')), 'c');
const bytesOf = (n: number, seed = 1) => {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = (i * 31 + seed) & 0xff;
  return b;
};
const BIG = 3 * 1024 * 1024 + 7;

describe('DiskBlobStore', () => {
  it('streams a large blob to a file and reads ranges back', async () => {
    const st = new DiskBlobStore(dir());
    const bytes = bytesOf(BIG);
    const w = st.writer(BIG, 'application/zip');
    for (let o = 0; o < BIG; o += 100_000)
      await w.write(bytes.subarray(o, o + 100_000));
    // Nothing visible before commit.
    expect(st.stat('h')).toBeUndefined();
    await w.commit('h', 60_000);
    expect(st.stat('h')).toEqual({ size: BIG, mime: 'application/zip' });
    expect(await st.read('h', 2_000_000, 9)).toEqual(
      bytes.subarray(2_000_000, 2_000_009)
    );
    // Clipped at the end.
    expect((await st.read('h', BIG - 3, 100)).length).toBe(3);
    expect(st.files()).toEqual(['h']);
  });

  it('keeps small blobs in memory', async () => {
    const st = new DiskBlobStore(dir());
    st.put('s', bytesOf(10), 'audio/wav', 60_000);
    expect(await st.read('s', 2, 3)).toEqual(bytesOf(10).subarray(2, 5));
    expect(st.files()).toEqual([]);
  });

  it('an aborted write leaves nothing behind', async () => {
    const st = new DiskBlobStore(dir());
    const w = st.writer(BIG, 'x');
    await w.write(bytesOf(1000));
    w.abort();
    await new Promise((r) => setTimeout(r, 20));
    expect(st.files()).toEqual([]);
    expect(st.stat('h')).toBeUndefined();
  });

  it('evicts the least recently used file past its cap and deletes it', async () => {
    const st = new DiskBlobStore(dir(), BIG * 2 + 10);
    st.put('a', bytesOf(BIG, 1), 'x', 60_000);
    st.put('b', bytesOf(BIG, 2), 'x', 60_000);
    st.stat('a');
    st.put('c', bytesOf(BIG, 3), 'x', 60_000);
    expect(st.stat('b')).toBeUndefined();
    expect(st.files().sort()).toEqual(['a', 'c']);
  });

  it('refuses a writer bigger than the free disk space', () => {
    const st = new DiskBlobStore(dir(), undefined, undefined, () => BIG);
    expect(() => st.writer(BIG, 'x')).toThrow(/free disk space/);
  });

  it('empties its folder on start', async () => {
    const d = dir();
    const a = new DiskBlobStore(d);
    a.put('a', bytesOf(BIG), 'x', 60_000);
    const b = new DiskBlobStore(d);
    expect(b.files()).toEqual([]);
  });

  it('removes the folders of processes that are gone', () => {
    const base = mkdtempSync(join(tmpdir(), 'vspark-blobs-'));
    // pid 2^22+ is above Linux's pid_max default; nothing runs there.
    const dead = join(base, '4194999');
    const mine = join(base, String(process.pid));
    const other = join(base, 'not-a-pid');
    for (const d of [dead, mine, other]) mkdirSync(d);
    removeStaleBlobDirs(base);
    expect(existsSync(dead)).toBe(false);
    expect(existsSync(mine)).toBe(true);
    expect(existsSync(other)).toBe(true);
  });

  it('nodeSha256 matches the portable hasher', () => {
    const bytes = bytesOf(50_000);
    const a = nodeSha256();
    const b = createSha256();
    a.update(bytes.subarray(0, 777));
    a.update(bytes.subarray(777));
    b.update(bytes);
    expect(a.digestHex()).toBe(b.digestHex());
  });
});
