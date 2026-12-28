import type { Locator } from '@playwright/test';

/** How far the scrolling panel around `inside` overflows sideways (px; 0
 *  when everything fits). The Properties panel scrolls vertically, so a
 *  control wider than its column turns into a sideways scroll. */
export const sidewaysOverflow = (inside: Locator): Promise<number> =>
  inside.evaluate((el) => {
    let p: HTMLElement | null = el as HTMLElement;
    while (p && !['auto', 'scroll'].includes(getComputedStyle(p).overflowY))
      p = p.parentElement;
    return p ? p.scrollWidth - p.clientWidth : 0;
  });

/** Whether an element's text is cut off (ellipsis) rather than shown whole. */
export const isTruncated = (el: Locator): Promise<boolean> =>
  el.evaluate((e) => e.scrollWidth > e.clientWidth);
