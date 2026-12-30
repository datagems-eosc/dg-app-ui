"use client";

import { Chip } from "@ui/Chip";
import { Tooltip } from "@ui/Tooltip";
import { useRef, useState } from "react";
import { chipsThatFit, presentValues } from "@/lib/datasetOverview";
import { cn } from "@/lib/utils";
import { foldToggleClass, useResize } from "./folding";

/**
 * One line, never a broken pill; a cut chip shows its whole text on hover.
 * The tooltip wrapper stays mounted either way, so the measured text node,
 * and the observer watching it, survive the chip being cut or uncut.
 */
function LineChip({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useResize(ref, (node) => setCut(node.scrollWidth > node.clientWidth), [text]);
  return (
    <Tooltip content={cut ? text : ""} className="flex max-w-full min-w-0">
      <Chip color="grey" size="xs" className="max-w-full min-w-0">
        <span ref={ref} className="truncate">
          {text}
        </span>
      </Chip>
    </Tooltip>
  );
}

export interface FoldedChipItem {
  id: string;
  label: string;
}

type FoldedChipListProps = (
  | { items: readonly string[]; keyedItems?: never }
  | { items?: never; keyedItems: readonly FoldedChipItem[] }
) & {
  /** Names the list and, unless `about` is given, ends the toggle's name. */
  label: string;
  /** Ends the toggle's name: "+3 more permissions". */
  about?: string;
  className?: string;
} & (
    | { lines?: number; visibleItems?: never }
    | { visibleItems: number; lines?: never }
  );

/**
 * Chips kept to whole items on `lines` lines, then "+N more", which expands
 * and collapses the list. String items are trimmed and deduplicated.
 * Use keyed items when distinct entries can share a label.
 */
export function FoldedChipList({
  items,
  keyedItems,
  label,
  about = label.toLowerCase(),
  lines = 2,
  visibleItems,
  className,
}: FoldedChipListProps) {
  const values =
    keyedItems ?? presentValues(items).map((label) => ({ id: label, label }));
  const measure = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLSpanElement>(null);
  const [fitted, setFitted] = useState(values.length);
  const count = visibleItems ?? fitted;
  const [expanded, setExpanded] = useState(false);
  const key = JSON.stringify(values);

  useResize(
    measure,
    (node) => {
      // Unrounded, like the chip widths it is compared with.
      const width = node.getBoundingClientRect().width;
      if (width <= 0) return;
      const chips = [...node.children].filter(
        (child) => child !== toggle.current,
      );
      setFitted(
        chipsThatFit(
          chips.map((chip) =>
            Math.min(chip.getBoundingClientRect().width, width),
          ),
          width,
          lines,
          toggle.current?.getBoundingClientRect().width,
        ),
      );
    },
    [key, lines, visibleItems],
  );

  // A new list starts folded.
  const [listKey, setListKey] = useState(key);
  if (listKey !== key) {
    setListKey(key);
    setExpanded(false);
  }

  if (values.length === 0) return null;
  const folded = count < values.length;
  const shown = expanded ? values : values.slice(0, count);

  return (
    <div className={cn("relative min-w-0", className)}>
      {visibleItems === undefined && (
        <div
          ref={measure}
          aria-hidden="true"
          inert
          className="invisible absolute inset-x-0 flex h-0 overflow-hidden"
        >
          {values.map(({ id, label }) => (
            <span key={id} className="shrink-0">
              {/* The text comes from CSS, so the copy adds nothing to find or read. */}
              <Chip color="grey" size="xs" className="whitespace-nowrap">
                <span
                  data-measure-text={label}
                  className="after:content-[attr(data-measure-text)]"
                />
              </Chip>
            </span>
          ))}
          {/* The widest "+N more" this list can show. */}
          <span
            ref={toggle}
            className="inline-flex h-6 shrink-0 items-center rounded-full border px-2 text-xs font-medium whitespace-nowrap"
          >
            <span
              data-measure-text={`+${values.length} more`}
              className="after:content-[attr(data-measure-text)]"
            />
          </span>
        </div>
      )}
      <ul
        aria-label={label}
        className={cn(
          "flex gap-1.5 leading-none",
          (visibleItems === undefined || expanded) && "flex-wrap",
        )}
      >
        {shown.map(({ id, label }) => (
          <li key={id} className="flex max-w-full min-w-0">
            <LineChip text={label} />
          </li>
        ))}
        {folded && (
          <li className="flex">
            <ChipListToggle
              expanded={expanded}
              hiddenCount={values.length - count}
              about={about}
              onToggle={() => setExpanded(!expanded)}
            />
          </li>
        )}
      </ul>
    </div>
  );
}

export function ChipListToggle({
  className,
  expanded,
  hiddenCount,
  about,
  onToggle,
}: {
  className?: string;
  expanded: boolean;
  hiddenCount: number;
  about: string;
  onToggle: React.MouseEventHandler<HTMLButtonElement>;
}) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label={
        expanded ? `Show less, ${about}` : `+${hiddenCount} more ${about}`
      }
      onClick={onToggle}
      className={cn(
        "inline-flex h-6 items-center rounded-full border border-slate-300 bg-white px-2 text-xs font-medium hover:bg-slate-75",
        foldToggleClass,
        className,
      )}
    >
      {expanded ? "Show less" : `+${hiddenCount} more`}
    </button>
  );
}
