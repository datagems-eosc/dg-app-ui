"use client";

import Markdown from "@ui/Markdown";
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { foldToggleClass, useResize } from "./folding";

const FALLBACK_LINE = 24;
const FOCUSABLE =
  "a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])";
/** Marks an element taken out of the tab order, with its own tabindex. */
const CLIPPED = "data-folded-tabindex";

/**
 * While the text is cut to `limit` px, what can take focus wholly below the
 * cut leaves the tab order. A link the cut crosses is partly visible and
 * keeps its place; so does everything once unfolded.
 */
function keepClippedOutOfTabOrder(node: HTMLElement, limit?: number) {
  for (const element of node.querySelectorAll<HTMLElement>(`[${CLIPPED}]`)) {
    const own = element.getAttribute(CLIPPED);
    if (own) element.setAttribute("tabindex", own);
    else element.removeAttribute("tabindex");
    element.removeAttribute(CLIPPED);
  }
  if (limit === undefined) return;
  const bottom = node.getBoundingClientRect().top + limit;
  for (const element of node.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    // 1 px of tolerance for subpixel line positions.
    if (element.getBoundingClientRect().top < bottom - 1) continue;
    element.setAttribute(CLIPPED, element.getAttribute("tabindex") ?? "");
    element.setAttribute("tabindex", "-1");
  }
}
/** Folding has to hide at least this many lines to be worth a click. */
const MIN_HIDDEN = 2;

interface FoldedTextProps {
  text: string;
  /** Lines shown while folded. */
  lines: number;
  /** Fewer lines while the text is narrower than `below` px, as on phones. */
  narrow?: { below: number; lines: number };
  /** Ends the toggle's accessible name: "Show more of the citation". */
  about: string;
  /** Renders the text as Markdown, as descriptions are written. */
  markdown?: boolean;
  className?: string;
}

/** Long text cut to `lines` lines with "Show more" / "Show less". */
export function FoldedText({
  text,
  lines: wideLines,
  narrow,
  about,
  markdown = false,
  className,
}: FoldedTextProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState<number>();
  const [expanded, setExpanded] = useState(false);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;

  useResize(
    ref,
    (node) => {
      const line =
        Number.parseFloat(getComputedStyle(node).lineHeight) || FALLBACK_LINE;
      const total = Math.round(node.scrollHeight / line);
      const lines =
        narrow && node.clientWidth < narrow.below ? narrow.lines : wideLines;
      const next = total - lines >= MIN_HIDDEN ? lines * line : undefined;
      setLimit(next);
      // A reflow at the same limit re-renders nothing, so the cut is checked
      // here too.
      if (!expandedRef.current) keepClippedOutOfTabOrder(node, next);
    },
    [text, wideLines, narrow?.below, narrow?.lines],
  );

  const folded = limit !== undefined && !expanded;

  // Runs after every render: a new layout, text or fold state moves the cut.
  useLayoutEffect(() => {
    if (ref.current)
      keepClippedOutOfTabOrder(ref.current, folded ? limit : undefined);
  });

  return (
    <div className="min-w-0">
      <div
        ref={ref}
        data-folded={folded}
        className={cn("min-w-0 [overflow-wrap:anywhere]", className)}
        style={folded ? { maxHeight: limit, overflow: "hidden" } : undefined}
      >
        {markdown ? <Markdown content={text} /> : text}
      </div>
      {limit !== undefined && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={`${expanded ? "Show less" : "Show more"} of the ${about}`}
          onClick={() => setExpanded(!expanded)}
          className={cn(
            "mt-1 inline-flex min-h-6 items-center rounded-sm text-sm font-medium underline underline-offset-4 hover:opacity-80",
            foldToggleClass,
          )}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}
