"use client";

import { Button } from "@ui/Button";
import { Input } from "@ui/Input";
import { ShortenedName } from "@ui/ShortenedName";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search as SearchIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type {
  DatasetContentItem,
  DatasetContents,
} from "@/lib/datasetContents";
import { cn } from "@/lib/utils";
import { ContentIcon } from "./ContentIcon";

/** Lists this long get a search field. */
const SEARCH_FROM = 8;

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const focusRing =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-850";

interface NavigationProps {
  contents: DatasetContents;
  selectedId: string;
  onSelect: (id: string) => void;
}

function Row({
  item,
  showFormat,
  showParent,
  selected,
  tabbable,
  onSelect,
}: {
  item: DatasetContentItem;
  showFormat: boolean;
  /** Rows come from several workbooks or databases, so each names its own. */
  showParent: boolean;
  selected: boolean;
  tabbable: boolean;
  onSelect: () => void;
}) {
  const meta = [
    showParent && item.parentName && `In ${item.parentName}`,
    showFormat && item.format,
    item.size,
    !item.entry && "No preview",
  ].filter(Boolean);
  return (
    <li>
      <button
        type="button"
        data-item={item.id}
        aria-current={selected ? "true" : undefined}
        tabIndex={tabbable ? 0 : -1}
        onClick={onSelect}
        className={cn(
          "relative flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-1.5 text-left transition-colors",
          focusRing,
          selected
            ? "bg-blue-75 before:absolute before:inset-y-2 before:left-0 before:w-0.75 before:rounded-full before:bg-blue-850"
            : "hover:bg-slate-75",
        )}
      >
        <ContentIcon
          kind={item.kind}
          format={item.format}
          className={selected ? "text-blue-850" : "text-icon"}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <ShortenedName
            name={item.name}
            className={cn(
              "text-sm leading-5 text-gray-750",
              selected && "font-medium",
            )}
          />
          {meta.length > 0 && (
            <span className="text-xs leading-4.5 text-gray-650">
              {meta.join(" · ")}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

/** One Tab stop; the arrows, Home and End move inside the list. */
function ContentList({
  contents: { items, noun, sameFormat, severalParents },
  selectedId,
  onSelect,
  listClassName,
  onEscape,
}: NavigationProps & { listClassName?: string; onEscape?: () => void }) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState(selectedId);
  const listRef = useRef<HTMLUListElement>(null);
  const needle = query.trim().toLowerCase();
  const matches = needle
    ? items.filter((item) => item.name.toLowerCase().includes(needle))
    : items;
  const stop = matches.some((item) => item.id === activeId)
    ? activeId
    : matches.some((item) => item.id === selectedId)
      ? selectedId
      : matches[0]?.id;

  useEffect(() => setActiveId(selectedId), [selectedId]);

  // Keeps a new selection in view by scrolling the list only, never the
  // page. The list starts at its top.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(
      `[data-item="${CSS.escape(selectedId)}"]`,
    );
    if (!list || !row) return;
    const top = row.offsetTop - list.offsetTop;
    if (
      top < list.scrollTop ||
      top + row.offsetHeight > list.scrollTop + list.clientHeight
    )
      list.scrollTop = top - list.clientHeight / 2;
  }, [selectedId]);

  const focusRow = (index: number) => {
    const item = matches[index];
    if (!item) return;
    setActiveId(item.id);
    listRef.current
      ?.querySelector<HTMLElement>(`[data-item="${CSS.escape(item.id)}"]`)
      ?.focus();
  };

  return (
    <>
      {items.length >= SEARCH_FROM && (
        <div className="border-b border-slate-200 p-3">
          <Input
            id={searchId}
            type="search"
            aria-label={`Search ${noun.many}`}
            placeholder={`Search ${noun.many}`}
            icon={
              <SearchIcon aria-hidden="true" className="size-4 text-icon" />
            }
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown") return;
              event.preventDefault();
              focusRow(0);
            }}
          />
          <p
            role="status"
            className={needle ? "mt-2 px-1 text-xs text-gray-650" : "sr-only"}
          >
            {needle &&
              (matches.length > 0
                ? `${matches.length.toLocaleString("en-US")} found`
                : `No ${noun.many} found`)}
          </p>
        </div>
      )}
      <ul
        ref={listRef}
        onKeyDown={(event) => {
          if (event.key === "Escape" && onEscape) {
            event.preventDefault();
            onEscape();
            return;
          }
          const index = matches.findIndex((item) => item.id === stop);
          const next = {
            ArrowDown: Math.min(index + 1, matches.length - 1),
            ArrowUp: Math.max(index - 1, 0),
            Home: 0,
            End: matches.length - 1,
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          focusRow(next);
        }}
        className={cn(
          "overflow-y-auto overscroll-contain p-2",
          matches.length === 0 && "hidden",
          listClassName,
        )}
      >
        {matches.map((item) => (
          <Row
            key={item.id}
            item={item}
            showFormat={!sameFormat}
            showParent={severalParents}
            selected={item.id === selectedId}
            tabbable={item.id === stop}
            onSelect={() => onSelect(item.id)}
          />
        ))}
      </ul>
    </>
  );
}

/** Wide screens: the list beside the card. */
export function ContentRail({
  className,
  ...props
}: NavigationProps & { className?: string }) {
  const { items, noun } = props.contents;
  return (
    <nav
      aria-label={`Dataset ${noun.many}`}
      className={cn(
        "flex max-h-[min(44rem,calc(100vh-7rem))] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white",
        className,
      )}
    >
      <h3 className="flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 text-base font-medium text-gray-750">
        {capital(noun.many)}
        <span className="text-sm font-normal text-gray-650">
          {items.length.toLocaleString("en-US")}
        </span>
      </h3>
      <ContentList {...props} listClassName="min-h-0 flex-1" />
    </nav>
  );
}

/** Narrow screens: a picker above the card, with previous and next. */
export function ContentPicker({
  className,
  onNameCutChange,
  ...props
}: NavigationProps & {
  className?: string;
  onNameCutChange?: (cut: boolean) => void;
}) {
  const { items, noun } = props.contents;
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const index = items.findIndex((item) => item.id === props.selectedId);
  const selected = items[index];

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!open) return;
    const target =
      panelRef.current?.querySelector<HTMLElement>("input") ??
      panelRef.current?.querySelector<HTMLElement>("[aria-current]");
    target?.focus({ preventScroll: true });
    const outside = (event: MouseEvent) => {
      if (!navRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);

  return (
    <nav
      ref={navRef}
      aria-label={`Choose a ${noun.one}`}
      className={cn("relative", className)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          close();
        }
      }}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
    >
      <div className="flex items-center gap-2">
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => (open ? close() : setOpen(true))}
          className={cn(
            "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-4xl border border-slate-350 bg-white px-3 text-left text-sm text-gray-750 transition-colors hover:border-slate-450",
            focusRing,
          )}
        >
          {selected && (
            <ContentIcon
              kind={selected.kind}
              format={selected.format}
              className="text-icon"
            />
          )}
          <span className="min-w-0 flex-1">
            {selected && (
              <ShortenedName
                name={selected.name}
                onCutChange={onNameCutChange}
              />
            )}
          </span>
          <span className="shrink-0 text-gray-650">
            {index + 1} of {items.length}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 text-slate-500 transition-transform motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
        </button>
        {([-1, 1] as const).map((delta) => {
          const target = items[index + delta];
          const Arrow = delta < 0 ? ChevronLeft : ChevronRight;
          return (
            <Button
              key={delta}
              variant="outline"
              size="icon"
              className="size-11 shrink-0"
              aria-label={`${delta < 0 ? "Previous" : "Next"} ${noun.one}`}
              disabled={!target}
              onClick={() => target && props.onSelect(target.id)}
            >
              <Arrow aria-hidden="true" className="size-4" />
            </Button>
          );
        })}
      </div>
      {open && (
        <div
          id={panelId}
          ref={panelRef}
          className="absolute z-40 mt-1 flex max-h-[min(28rem,70vh)] w-full flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md"
        >
          <ContentList
            {...props}
            onSelect={(id) => {
              props.onSelect(id);
              close();
            }}
            onEscape={close}
            listClassName="min-h-0 flex-1"
          />
        </div>
      )}
    </nav>
  );
}
