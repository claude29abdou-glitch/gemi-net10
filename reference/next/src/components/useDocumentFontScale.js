'use client';

import { useLayoutEffect, useRef } from 'react';

const FIT_BOXES = '.c12-meta-table td, .c12-lines-table th, .c12-lines-table td, .c12-footer-table td, .c11-header-table td, .c11-lines-table th, .c11-lines-table td, .c11-footer-table td, .c7-table td, .c7-stub-box, .c7-copy3-box4';

// Scale the text rather than the form: the paper, table columns and box borders
// retain their official dimensions in both the preview and the printed page.
export function useDocumentFontScale(percent) {
  const rootRef = useRef(null);
  const baseSizes = useRef(new WeakMap());
  const baseHeights = useRef(new WeakMap());

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const elements = [root, ...root.querySelectorAll('*')]
      .filter((element) => element instanceof HTMLElement
        && [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()));
    const textElements = new Set(elements);
    for (const element of elements) {
      if (!baseSizes.current.has(element)) {
        baseSizes.current.set(element, Number.parseFloat(getComputedStyle(element).fontSize));
      }
    }

    const boxes = [...root.querySelectorAll(FIT_BOXES)];
    for (const box of boxes) {
      if (!baseHeights.current.has(box)) baseHeights.current.set(box, box.offsetHeight);
    }

    const requestedScale = percent / 100;
    for (const element of elements) {
      const base = baseSizes.current.get(element);
      if (Number.isFinite(base)) element.style.setProperty('font-size', `${base * requestedScale}px`, 'important');
    }

    // A long designation or note can need less space than the requested size.
    // Reduce only that box's text until its original height is respected.
    for (const box of boxes) {
      const contents = [box, ...box.querySelectorAll('*')].filter((element) => textElements.has(element));
      const maxHeight = baseHeights.current.get(box);
      let fitScale = requestedScale;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const tooTall = box.scrollHeight > Math.max(box.clientHeight, maxHeight) + 2
          || box.offsetHeight > maxHeight + 2;
        const tooWide = box.scrollWidth > box.clientWidth + 2;
        if (!tooTall && !tooWide) break;
        fitScale *= 0.94;
        if (fitScale < 0.65) break;
        for (const element of contents) {
          const base = baseSizes.current.get(element);
          if (Number.isFinite(base)) element.style.setProperty('font-size', `${base * fitScale}px`, 'important');
        }
      }
    }
  });

  return rootRef;
}
