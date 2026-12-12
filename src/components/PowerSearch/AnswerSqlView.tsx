"use client";

import { Button } from "@ui/Button";
import { Check, Copy, Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import { bindTables } from "@/lib/powerSearch/sqlBinding";
import { type PowerSearchValue, usePowerSearch } from "./PowerSearchContext";
import { SqlQueryRunner, useQueryableTables } from "./SqlQueryRunner";

interface AnswerSqlViewProps {
  sql: string;
}

const COPIED_FOR_MS = 2000;

/** Which tables the SQL reads, from the tables of the selected datasets. */
function ReadsFrom({
  sql,
  powerSearch,
}: {
  sql: string;
  powerSearch: PowerSearchValue;
}) {
  const tablesState = useQueryableTables(
    powerSearch.gateway,
    powerSearch.datasetIds,
  );
  if (tablesState.status !== "read") return null;
  const { rows } = bindTables(sql, tablesState.tables, {});
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-body-14-regular text-gray-650">
      Reads from
      {rows.map((row) =>
        row.table ? (
          <span
            key={row.id}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 text-descriptions-12-regular text-slate-850"
          >
            <code className="font-mono">{row.name}</code>·{" "}
            {row.table.datasetName}
          </span>
        ) : (
          <span
            key={row.id}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-dashed border-amber-300 bg-amber-50 px-2.5 text-descriptions-12-regular text-amber-800"
          >
            <code className="font-mono">{row.name}</code>·{" "}
            {row.status === "ambiguous"
              ? "in several selected datasets"
              : "not in your selected datasets"}
          </span>
        ),
      )}
    </div>
  );
}

/**
 * The SQL behind an answer, for everyone: read only with Copy. Users with
 * power-search access open it for editing with Edit query; once open, the
 * editor stays while access is read again or lost, and says why.
 */
export function AnswerSqlView({ sql }: AnswerSqlViewProps) {
  const powerSearch = usePowerSearch();
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_FOR_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  if (editing && powerSearch) {
    return (
      <SqlQueryRunner
        sql={sql}
        datasetIds={powerSearch.datasetIds}
        gateway={powerSearch.gateway}
        access={powerSearch.access}
        onRefused={powerSearch.recheck}
      />
    );
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sql);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const status = powerSearch?.access.status;

  return (
    <div className="flex flex-col gap-3 pb-1">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {status === "granted" && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setEditing(true)}
          >
            <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
            Edit query
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={copy}
          aria-label={copied ? "Copied" : "Copy SQL"}
        >
          {copied ? (
            <Check className="mr-2 h-4 w-4" aria-hidden="true" />
          ) : (
            <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-75 px-3 py-2 font-mono text-sm/6 text-slate-850">
        {sql}
      </pre>
      {powerSearch && <ReadsFrom sql={sql} powerSearch={powerSearch} />}
      {(powerSearch === null || status === "denied") && (
        <p className="text-descriptions-12-regular text-gray-650">
          Editing and running SQL needs power-search access on the datasets it
          reads.
        </p>
      )}
    </div>
  );
}
