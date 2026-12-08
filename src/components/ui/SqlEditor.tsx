"use client";

import { lazy, Suspense } from "react";
import { cn } from "@/lib/utils";
import type { SqlEditorProps } from "./CodeMirrorSqlEditor";

export type { SqlEditorProps } from "./CodeMirrorSqlEditor";

const CodeMirrorSqlEditor = lazy(() => import("./CodeMirrorSqlEditor"));

/**
 * SQL editor with syntax highlighting. The editor code loads on first use;
 * until then the SQL is shown as text in the same box.
 */
export function SqlEditor(props: SqlEditorProps) {
  return (
    <Suspense
      fallback={
        <pre
          aria-busy="true"
          className={cn(
            "min-h-28 w-full overflow-hidden whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm/6 text-slate-500",
            props.className,
          )}
        >
          {props.value}
        </pre>
      }
    >
      <CodeMirrorSqlEditor {...props} />
    </Suspense>
  );
}
