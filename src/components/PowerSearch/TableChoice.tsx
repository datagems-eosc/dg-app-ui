"use client";

import { Button } from "@ui/Button";
import { Select } from "@ui/Select";
import { Database, FileText } from "lucide-react";
import Link from "next/link";
import type React from "react";
import { useMemo, useState } from "react";
import { InlineNotice } from "@/components/ui/Notice";
import { APP_ROUTES } from "@/config/appUrls";
import { type BindingRow, closeTableMatch } from "@/lib/powerSearch/sqlBinding";
import type { ColumnUse } from "@/lib/powerSearch/sqlColumns";
import { type QueryableTable, tableFit } from "@/lib/powerSearch/tables";
import { middleEllipsis } from "@/lib/utils";

const listFormat = new Intl.ListFormat("en", { type: "conjunction" });

/**
 * One table of the SQL in the table form: the picker (tables having the
 * columns the SQL uses first) and why a choice is asked.
 */
export function TableChoice({
  row,
  tables,
  labels,
  uses,
  onChoose,
}: {
  row: BindingRow;
  tables: QueryableTable[];
  labels: ReadonlyMap<string, string>;
  /** Columns the SQL uses through this table. */
  uses: readonly ColumnUse[];
  onChoose: (key: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const close =
    row.status === "unmatched"
      ? closeTableMatch(row.name, tables, uses)
      : undefined;
  const fits = useMemo(
    () => new Map(tables.map((table) => [table.key, tableFit(table, uses)])),
    [tables, uses],
  );
  const columnsKnown = [...fits.values()].some((fit) => fit !== null);
  // A table whose columns are unknown may still have them.
  const possible = (table: QueryableTable) =>
    fits.get(table.key)?.fits !== false;
  const fitting = tables.filter(possible);
  const filtered = columnsKnown && !showAll;
  const usedNames = [...new Set(uses.map((use) => use.name))];
  const groups = useMemo(() => {
    const listed = filtered
      ? tables.filter(
          (table) => possible(table) || table.key === row.table?.key,
        )
      : tables;
    const byDataset = new Map<string, QueryableTable[]>();
    for (const table of listed) {
      byDataset.set(table.datasetId, [
        ...(byDataset.get(table.datasetId) ?? []),
        table,
      ]);
    }
    return [...byDataset].map(([datasetId, items]) => ({
      label: labels.get(datasetId) ?? datasetId,
      options: items.map((table) => {
        const lacks = fits.get(table.key)?.missing ?? [];
        return {
          value: table.key,
          label:
            lacks.length > 0
              ? `${middleEllipsis(table.name, 48)} · lacks ${lacks.join(", ")}`
              : middleEllipsis(table.name, 48),
          icon:
            table.kind === "database" ? (
              <Database className="h-4 w-4" aria-hidden="true" />
            ) : (
              <FileText className="h-4 w-4" aria-hidden="true" />
            ),
        };
      }),
    }));
  }, [tables, labels, fits, filtered, row.table?.key]);

  const name = <code className="font-mono">{row.name}</code>;
  let problem: React.ReactNode = null;
  if (row.selectedInEditor && !row.table) {
    problem = (
      <InlineNotice
        tone="caution"
        title="This table is no longer available. Choose it again in the SQL."
      />
    );
  } else if (row.table && (fits.get(row.table.key)?.missing.length ?? 0) > 0) {
    problem = (
      <InlineNotice
        tone="caution"
        title={`This table has no ${listFormat.format(fits.get(row.table.key)?.missing ?? [])}, which the SQL uses. The run will likely fail.`}
      />
    );
  } else if (row.table) {
    problem = null;
  } else if (columnsKnown && fitting.length === 0) {
    problem = (
      <p className="text-descriptions-12-regular text-gray-650">
        No selected dataset has a table with {listFormat.format(usedNames)}.{" "}
        <Link
          href={APP_ROUTES.BROWSE}
          className="text-sky-650 underline-offset-2 hover:underline"
        >
          Find datasets
        </Link>
      </p>
    );
  } else if (row.status === "needs-choice" && tables.length > 0) {
    problem = (
      <p className="text-descriptions-12-regular text-gray-650">
        Some tables didn’t load, so {name} couldn’t be matched. Choose it from
        the tables that did.
      </p>
    );
  } else if (row.status === "ambiguous") {
    problem = (
      <p className="text-descriptions-12-regular text-gray-650">
        {name} is in {row.candidates.length} selected datasets:{" "}
        {listFormat.format(
          row.candidates.map(
            (table) => labels.get(table.datasetId) ?? table.datasetName,
          ),
        )}
        . Choose one.
      </p>
    );
  } else if (close) {
    problem = (
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-descriptions-12-regular text-gray-650">
          No table {name} in your selected datasets. Did you mean{" "}
          <code className="font-mono">{close.name}</code>?
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChoose(close.key)}
        >
          Use {close.name}
        </Button>
        <span className="text-descriptions-12-regular text-gray-650">
          {labels.get(close.datasetId)}
        </span>
      </div>
    );
  } else if (row.status === "unmatched") {
    problem = (
      <p className="text-descriptions-12-regular text-gray-650">
        {name} isn’t in your selected datasets. The answer may have used a
        dataset you haven’t selected; add it and the table is matched
        automatically.{" "}
        <Link
          href={APP_ROUTES.BROWSE}
          className="text-sky-650 underline-offset-2 hover:underline"
        >
          Find datasets
        </Link>
      </p>
    );
  }

  return (
    <div
      role="group"
      aria-label={`Table ${row.name}`}
      className="grid gap-2 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)] sm:items-start sm:gap-4"
    >
      <code className="truncate pt-1.75 font-mono text-body-14-regular text-slate-850">
        {row.name}
      </code>
      <div className="min-w-0 space-y-1.5">
        {row.selectedInEditor ? null : (
          <Select
            value={row.table?.key ?? ""}
            onChange={onChoose}
            groupedOptions={groups}
            placeholder={
              filtered && fitting.length > 0
                ? "Choose a table with these columns"
                : "Choose a table"
            }
          />
        )}
        {row.table && (
          <p className="truncate pl-3 text-descriptions-12-regular text-gray-650">
            {labels.get(row.table.datasetId) ?? row.table.datasetName}
          </p>
        )}
        {problem}
        {filtered && !row.selectedInEditor && tables.length > fitting.length ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="shadow-none"
            onClick={() => setShowAll(true)}
          >
            Show all tables
          </Button>
        ) : null}
      </div>
    </div>
  );
}
