"use client";

import { Button } from "@ui/Button";
import { Check, Copy, Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import { bindTables } from "@/lib/powerSearch/sqlBinding";
import { type PowerSearchValue, usePowerSearch } from "./PowerSearchContext";
import { ReadsFrom } from "./ReadsFrom";
import {
  datasetLabels,
  SqlQueryRunner,
  useQueryableTables,
} from "./SqlQueryRunner";

interface AnswerSqlViewProps {
  sql: string;
}

const COPIED_FOR_MS = 2000;

/** Which tables the SQL reads, from the tables of the selected datasets. */
function AnswerReadsFrom({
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
  const { rows } = bindTables(sql, tablesState.tables, {}, [], {
    catalogueComplete: tablesState.failedDatasetIds.length === 0,
  });
  return <ReadsFrom rows={rows} labels={datasetLabels(tablesState.tables)} />;
}

/**
 * The SQL behind an answer, for everyone: read only with Copy. Users with
 * power-search access open it for editing with Edit query; once open, the
 * editor stays while access is read again or lost, and says why.
 */
export function AnswerSqlView({ sql }: AnswerSqlViewProps) {
  const powerSearch = usePowerSearch();
  const [editing, setEditing] = useState(false);
  // On a phone the editor is a full-height sheet above the chat input;
  // closing it keeps the draft.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_FOR_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  if (editing && powerSearch) {
    return (
      <>
        <div
          className={
            sheetOpen
              ? "max-sm:fixed max-sm:inset-0 max-sm:z-50 max-sm:overflow-y-auto max-sm:bg-white max-sm:px-4 max-sm:pt-4"
              : "max-sm:hidden"
          }
        >
          <div className="mb-3 flex items-center justify-between sm:hidden">
            <h3 className="text-body-16-semibold text-slate-850">Edit query</h3>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSheetOpen(false)}
            >
              Close editor
            </Button>
          </div>
          <SqlQueryRunner
            sql={sql}
            datasetIds={powerSearch.datasetIds}
            gateway={powerSearch.gateway}
            access={powerSearch.access}
            onRefused={powerSearch.recheck}
          />
        </div>
        {sheetOpen ? null : (
          <div className="sm:hidden">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSheetOpen(true)}
            >
              <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
              Continue editing
            </Button>
          </div>
        )}
      </>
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
            onClick={() => {
              setEditing(true);
              setSheetOpen(true);
            }}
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
      {powerSearch && <AnswerReadsFrom sql={sql} powerSearch={powerSearch} />}
      {status === "denied" && (
        <p className="text-descriptions-12-regular text-gray-650">
          Editing and running SQL needs power-search access on the datasets it
          reads.
        </p>
      )}
    </div>
  );
}
