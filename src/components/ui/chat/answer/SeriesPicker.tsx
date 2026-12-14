"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { AnswerColumn } from "@/lib/answerData/interpret";
import { MAX_SERIES } from "./seriesColors";

interface SeriesPickerProps {
  columns: readonly AnswerColumn[];
  drawn: readonly string[];
  colors: Readonly<Record<string, string>>;
  onChange: (drawn: string[]) => void;
}

function Swatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]"
      style={{ backgroundColor: color }}
    />
  );
}

/**
 * Which columns the chart draws: a checkbox per numeric column, up to
 * MAX_SERIES at once. Text columns are listed, disabled, so nothing seems
 * to be missing.
 */
export function SeriesPicker({
  columns,
  drawn,
  colors,
  onChange,
}: SeriesPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const numeric = columns.filter((column) => column.kind === "number");
  const text = columns.filter((column) => column.kind === "text");
  const full = drawn.length >= MAX_SERIES;
  const drawnColumns = numeric.filter((column) => drawn.includes(column.name));

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const toggle = (name: string) =>
    onChange(
      drawn.includes(name)
        ? drawn.filter((current) => current !== name)
        : numeric
            .map((c) => c.name)
            .filter((n) => n === name || drawn.includes(n)),
    );

  return (
    <div
      ref={rootRef}
      className="relative flex flex-wrap items-center gap-2"
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <span className="text-body-14-regular text-gray-650">Show</span>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`Columns to draw: ${drawnColumns.map((c) => c.label).join(", ") || "none"}`}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-8 max-w-full items-center gap-3 rounded-lg border border-slate-350 bg-white px-3 py-1 text-body-14-medium text-slate-850 hover:bg-slate-75 focus-visible:outline-2 focus-visible:outline-blue-500"
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {drawnColumns.length === 0 ? (
            <span className="text-gray-650">No column</span>
          ) : (
            drawnColumns.map((column) => (
              <span key={column.name} className="flex items-center gap-1.5">
                <Swatch color={colors[column.name]} />
                {column.label}
              </span>
            ))
          )}
        </span>
        <ChevronDown
          className="h-4 w-4 shrink-0 text-icon"
          aria-hidden="true"
        />
      </button>
      {open && (
        <div
          id={listId}
          role="group"
          aria-label="Columns to draw"
          className="absolute top-full left-10 z-20 mt-1 w-80 max-w-[calc(100vw-4rem)] rounded-lg border border-slate-200 bg-white py-1 shadow-s3"
        >
          <p className="flex justify-between px-3 py-1.5 text-descriptions-12-regular text-slate-450">
            <span>Columns to draw</span>
            <span>
              {drawn.length} of up to {MAX_SERIES}
            </span>
          </p>
          {numeric.map((column) => {
            const checked = drawn.includes(column.name);
            return (
              <label
                key={column.name}
                className={`flex items-center gap-2.5 px-3 py-2 text-body-14-regular ${
                  !checked && full
                    ? "text-slate-450"
                    : "cursor-pointer text-slate-850 hover:bg-slate-75"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && full}
                  onChange={() => toggle(column.name)}
                  className="h-4 w-4 shrink-0"
                  style={{ accentColor: colors[column.name] ?? "#2563eb" }}
                />
                <span className="min-w-0">
                  {column.label}{" "}
                  <code className="font-mono text-xs text-slate-450">
                    {column.name}
                  </code>
                </span>
              </label>
            );
          })}
          {text.length > 0 && (
            <div className="mt-1 border-t border-slate-200 pt-1">
              {text.map((column) => (
                <label
                  key={column.name}
                  className="flex items-center gap-2.5 px-3 py-2 text-body-14-regular text-slate-450"
                >
                  <input
                    type="checkbox"
                    disabled
                    className="h-4 w-4 shrink-0"
                  />
                  <span>{column.label} · text, can’t be drawn</span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
