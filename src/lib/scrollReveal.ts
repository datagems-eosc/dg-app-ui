interface Span {
  top: number;
  bottom: number;
}

const GAP = 16;

/**
 * How far to scroll so `target` is in the visible `band`: with `anchor` (the
 * control above it that the user acted on) at the top of the band where there
 * is room, else as little as keeps the target in view. `null` when the target
 * is already in view. Positive scrolls down.
 */
export function revealDelta({
  band,
  target,
  anchorTop,
}: {
  band: Span;
  target: Span;
  anchorTop: number;
}): number | null {
  if (target.top >= band.top && target.bottom <= band.bottom) return null;
  const anchorAtTop = anchorTop - band.top - GAP;
  const targetBottomInView = target.bottom - band.bottom + GAP;
  const targetTopInView = target.top - band.top - GAP;
  return Math.min(Math.max(anchorAtTop, targetBottomInView), targetTopInView);
}

const isScroller = (element: Element) =>
  /(auto|scroll|overlay)/.test(getComputedStyle(element).overflowY) &&
  element.scrollHeight > element.clientHeight;

function scrollerOf(element: Element): Element | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (node === document.body || node === document.documentElement) break;
    if (isScroller(node)) return node;
  }
  return null;
}

function coveredByOverlay(x: number, y: number, own: Element): boolean {
  const hit = document.elementFromPoint(x, y);
  if (!hit || own.contains(hit)) return false;
  for (let node: Element | null = hit; node; node = node.parentElement) {
    const { position } = getComputedStyle(node);
    if (position === "fixed" || position === "sticky") return true;
  }
  return false;
}

/** The part of the scroller (or window) at `x` not covered by fixed or sticky bars. */
function visibleBand(scroller: Element | null, x: number, own: Element): Span {
  const viewportBottom = window.visualViewport?.height ?? window.innerHeight;
  const frame = scroller?.getBoundingClientRect();
  let top = Math.max(0, frame?.top ?? 0);
  let bottom = Math.min(viewportBottom, frame?.bottom ?? viewportBottom);
  const middle = (top + bottom) / 2;
  while (top < middle && coveredByOverlay(x, top + 1, own)) top += 4;
  while (bottom > middle && coveredByOverlay(x, bottom - 1, own)) bottom -= 4;
  return { top, bottom };
}

/**
 * Scrolls `target` into view below `anchor` when it is hidden, once, in the
 * container that actually scrolls. Focus is left where it is; motion follows
 * the user's reduced-motion setting.
 */
export function revealBelow(target: Element, anchor: Element): void {
  const scroller = scrollerOf(target);
  const targetRect = target.getBoundingClientRect();
  const delta = revealDelta({
    band: visibleBand(
      scroller,
      targetRect.left + Math.min(targetRect.width / 2, 48),
      target,
    ),
    target: targetRect,
    anchorTop: anchor.getBoundingClientRect().top,
  });
  if (delta === null) return;
  const behavior: ScrollBehavior = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches
    ? "auto"
    : "smooth";
  (scroller ?? window).scrollBy({ top: delta, behavior });
}
