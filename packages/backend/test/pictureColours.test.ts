import { afterEach, describe, expect, it } from 'vitest';
import {
  loadSharp,
  pictureColoursOf,
  pictureColoursOfBytes,
  readPicture,
  resetPictureColours,
} from '../src/pictures/colours.js';

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">${body}</svg>`;
const dataUrl = (s: string) =>
  `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;

afterEach(() => resetPictureColours());

describe('picture colours on the backend (sharp)', () => {
  it('reads a picture’s colours, weighted by area', async () => {
    const c = await pictureColoursOfBytes(
      Buffer.from(
        svg(
          '<rect width="100" height="100" fill="#cc2222"/><rect width="30" height="30" fill="#2244cc"/>'
        )
      )
    );
    expect(c).not.toBeNull();
    // OKLab: red has a > 0, blue b < 0. The red covers most of it.
    const red = c!.find((p) => p.lab[1] > 0.1)!;
    const blue = c!.find((p) => p.lab[2] < -0.1)!;
    expect(red.share).toBeGreaterThan(blue.share);
  });

  it('reads data: URLs, refuses other schemes', async () => {
    expect(
      await readPicture(dataUrl(svg('<rect width="100" height="100"/>')))
    ).not.toBeNull();
    expect(await readPicture('file:///etc/passwd')).toBeNull();
    expect(await readPicture('/uploads/x.png')).toBeNull();
  });

  it('a picture it can’t read has no colours', async () => {
    expect(
      await pictureColoursOfBytes(Buffer.from('not a picture'))
    ).toBeNull();
    expect(await pictureColoursOf('nope://x')).toBeNull();
  });

  it('caches by address', async () => {
    const src = dataUrl(svg('<rect width="100" height="100" fill="#22aa44"/>'));
    expect(pictureColoursOf(src)).toBe(pictureColoursOf(src));
    expect(await pictureColoursOf(src)).not.toBeNull();
  });

  it('without sharp: no colours, no crash', async () => {
    resetPictureColours();
    const warn = console.warn;
    console.warn = () => {};
    try {
      expect(
        await loadSharp(() => Promise.reject(new Error('missing')))
      ).toBeNull();
      expect(
        await pictureColoursOfBytes(Buffer.from(svg('<rect/>')))
      ).toBeNull();
    } finally {
      console.warn = warn;
    }
  });
});
