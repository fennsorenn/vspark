/**
 * The output window's X11 helper (packages/output-window/x11.cjs): which
 * DISPLAY values it handles, and the Xauthority cookie lookup.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { localDisplayNumber, readCookie } = require('../../output-window/x11.cjs') as {
  localDisplayNumber: (d: string | undefined) => string | null;
  readCookie: (n: string) => Buffer | null;
};

/** One Xauthority entry (all fields big-endian length-prefixed). */
function entry(family: number, address: string, number: string, name: string, data: Buffer) {
  const s = (b: Buffer) => {
    const len = Buffer.alloc(2);
    len.writeUInt16BE(b.length);
    return Buffer.concat([len, b]);
  };
  const fam = Buffer.alloc(2);
  fam.writeUInt16BE(family);
  return Buffer.concat([fam, s(Buffer.from(address)), s(Buffer.from(number)), s(Buffer.from(name)), s(data)]);
}

describe('localDisplayNumber', () => {
  it('accepts local displays only', () => {
    expect(localDisplayNumber(':0')).toBe('0');
    expect(localDisplayNumber(':1.0')).toBe('1');
    expect(localDisplayNumber('unix:2')).toBe('2');
    expect(localDisplayNumber('remote:0')).toBeNull();
    expect(localDisplayNumber('')).toBeNull();
    expect(localDisplayNumber(undefined)).toBeNull();
  });
});

describe('readCookie', () => {
  const saved = process.env.XAUTHORITY;
  let dir = '';
  afterEach(() => {
    process.env.XAUTHORITY = saved;
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const write = (buf: Buffer) => {
    dir = mkdtempSync(join(tmpdir(), 'xauth-'));
    const file = join(dir, 'Xauthority');
    writeFileSync(file, buf);
    process.env.XAUTHORITY = file;
  };

  it("picks this host's MIT cookie for the display number", () => {
    const want = Buffer.from('0123456789abcdef');
    write(
      Buffer.concat([
        entry(256, 'otherhost', '0', 'MIT-MAGIC-COOKIE-1', Buffer.from('nope')),
        entry(256, hostname(), '1', 'MIT-MAGIC-COOKIE-1', Buffer.from('wrong display')),
        entry(256, hostname(), '0', 'XDM-AUTHORIZATION-1', Buffer.from('other scheme')),
        entry(256, hostname(), '0', 'MIT-MAGIC-COOKIE-1', want),
      ])
    );
    expect(readCookie('0')).toEqual(want);
  });

  it('accepts a wildcard entry, and gives null when there is none', () => {
    write(entry(0xffff, '', '', 'MIT-MAGIC-COOKIE-1', Buffer.from('wild')));
    expect(readCookie('3')?.toString()).toBe('wild');
    write(entry(256, 'otherhost', '0', 'MIT-MAGIC-COOKIE-1', Buffer.from('x')));
    expect(readCookie('0')).toBeNull();
    process.env.XAUTHORITY = join(tmpdir(), 'does-not-exist-xauth');
    expect(readCookie('0')).toBeNull();
  });
});
