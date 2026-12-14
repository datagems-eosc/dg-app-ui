"use client";

import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";

const STORAGE_KEY = "dg.sqlEditingHelp.open";

function readOpen(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function saveOpen(open: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, open ? "1" : "0");
  } catch {
    // Without storage the help simply starts collapsed next time.
  }
}

const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded border border-slate-300 bg-white px-1.5 font-mono text-descriptions-12-regular text-slate-850">
    {children}
  </kbd>
);

/**
 * How to use the SQL editor, collapsed until the user opens it; the summary
 * line already names the two shortcuts. Open or closed is remembered per
 * browser.
 */
export function SqlEditingHelp({ describedById }: { describedById?: string }) {
  const [open, setOpen] = useState(readOpen);
  return (
    <details
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        setOpen(next);
        saveOpen(next);
      }}
      className="group rounded-lg border border-slate-200"
    >
      <summary className="flex min-h-9 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 text-descriptions-12-regular text-gray-650 hover:bg-slate-75 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-850 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-icon transition-transform group-open:rotate-90 motion-reduce:transition-none"
        />
        <span className="text-body-14-medium text-gray-750">How to edit</span>
        <span id={describedById}>
          <Key>@</Key> picks a table · <Key>.</Key> picks a column
        </span>
      </summary>
      <ul className="space-y-2 px-3 pt-1 pb-3 pl-9 text-body-14-regular text-slate-850 marker:text-gray-650 list-disc">
        <li>
          <b className="font-medium">Tables:</b> type <Key>@</Key> after FROM or
          JOIN and pick from your selected datasets. Typing filters the list.
        </li>
        <li>
          <b className="font-medium">Columns:</b> type a table name or its alias
          and <Key>.</Key>, as in <code className="font-mono">m.</code>, to pick
          one of its columns.
        </li>
        <li>
          <b className="font-medium">Change a name:</b> click a marked table or
          column, or put the cursor on it and press <Key>Ctrl</Key>+
          <Key>Space</Key> or <Key>F2</Key>.
        </li>
        <li>
          <b className="font-medium">Run query</b> runs on your selected
          datasets (<Key>Ctrl</Key>+<Key>Enter</Key>, <Key>⌘</Key>+
          <Key>Enter</Key> on a Mac). The result shows below and isn’t saved to
          the conversation; Download CSV gets every row.
        </li>
        <li>
          <b className="font-medium">What works:</b> one SELECT, with subqueries
          and WITH. Not supported yet:{" "}
          <code className="font-mono">SELECT *</code> and plain UNION.
        </li>
        <li>
          <b className="font-medium">Reset to original</b> brings back the
          answer’s SQL.
        </li>
      </ul>
    </details>
  );
}
