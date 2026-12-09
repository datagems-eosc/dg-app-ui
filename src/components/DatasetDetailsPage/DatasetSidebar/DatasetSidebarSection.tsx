"use client";

import { Chip } from "@ui/Chip";
import { type FoldedChipItem, FoldedChipList } from "@ui/FoldedChipList";
import { useResize } from "@ui/folding";
import { type ReactNode, useRef, useState } from "react";
import { fitsOnOneRow } from "@/lib/datasetOverview";
import { cn } from "@/lib/utils";
import {
  OVERVIEW_CARD_ATTRIBUTE,
  overviewGutterClass,
  overviewHeadingClass,
} from "../DatasetOverview/DatasetOverview";

/** Muted copy for a section with nothing to list. */
export const sidebarNoteClass = "text-sm leading-6 text-gray-650";

const width = (node: Element | null | undefined) =>
  node?.getBoundingClientRect().width ?? 0;

/**
 * A section of the Overview's right column: a title with an optional action,
 * then its chips or, without any, the `empty` note. On a phone card the state
 * sits between the title and the action when all three fit on one row.
 */
export default function DatasetSidebarSection({
  title,
  action,
  items = [],
  empty,
  about,
  children,
}: {
  title: string;
  action?: ReactNode;
  items?: readonly FoldedChipItem[];
  empty?: string;
  /** Ends the "+N more" toggle's name. */
  about?: string;
  /** Rendered after the section's content, such as a dialog. */
  children?: ReactNode;
}) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const [inline, setInline] = useState(false);

  useResize(
    sectionRef,
    (section) => {
      const row = section.querySelector<HTMLElement>('[data-part="row"]');
      if (!row) return;
      const part = (name: string) =>
        width(section.querySelector(`[data-part="${name}"]`));
      const card =
        section.closest(`[${OVERVIEW_CARD_ATTRIBUTE}]`)?.clientWidth ??
        section.clientWidth;
      setInline(
        fitsOnOneRow({
          card,
          row: row.clientWidth,
          title: part("title"),
          state: part("probe"),
          action: part("action"),
        }),
      );
    },
    [items.map(({ label }) => label).join("\n"), empty, Boolean(action)],
  );

  const state =
    items.length > 0 ? (
      <FoldedChipList keyedItems={items} label={title} about={about} />
    ) : empty ? (
      <p className={sidebarNoteClass}>{empty}</p>
    ) : null;

  return (
    <div
      ref={sectionRef}
      className={cn(
        overviewGutterClass,
        "relative flex min-w-0 flex-col gap-2",
        inline ? "py-1" : "pt-3 pb-4",
      )}
    >
      <div
        data-part="row"
        className={cn(
          "flex items-center gap-2",
          inline ? "min-h-11" : "min-h-8 flex-wrap justify-between",
        )}
      >
        <h3
          data-part="title"
          className={cn(overviewHeadingClass, "shrink-0 whitespace-nowrap")}
        >
          {title}
        </h3>
        {inline && <div className="ml-auto w-max min-w-0">{state}</div>}
        {action && (
          <span data-part="action" className="shrink-0">
            {action}
          </span>
        )}
      </div>
      {!inline && state}
      {/* The state laid out on one line, measured but never shown or read. */}
      <div
        aria-hidden="true"
        inert
        className="invisible absolute h-0 w-0 overflow-hidden"
      >
        <span
          data-part="probe"
          className={`inline-flex w-max gap-1.5 whitespace-nowrap ${sidebarNoteClass}`}
        >
          {items.length > 0 ? (
            items.map(({ id, label }) => (
              <Chip key={id} color="grey" size="xs">
                <span
                  data-measure-text={label}
                  className="after:content-[attr(data-measure-text)]"
                />
              </Chip>
            ))
          ) : (
            <span
              data-measure-text={empty}
              className="after:content-[attr(data-measure-text)]"
            />
          )}
        </span>
      </div>
      {children}
    </div>
  );
}
