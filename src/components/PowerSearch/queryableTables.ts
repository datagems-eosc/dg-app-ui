"use client";

import { useEffect, useState } from "react";
import type { SqlTableOption } from "@/components/ui/sqlTableAutocomplete";
import type { PowerSearchGateway } from "@/lib/powerSearch/gateway";
import type { BindingRow } from "@/lib/powerSearch/sqlBinding";
import type { QueryableTable } from "@/lib/powerSearch/tables";

export type TablesState =
  | { status: "loading" }
  | { status: "read"; tables: QueryableTable[]; failedDatasetIds: string[] };

const LOADING: TablesState = { status: "loading" };

/** The tables of the current selection; loading until they are read for it. */
export function useQueryableTables(
  gateway: PowerSearchGateway,
  datasetIds: readonly string[],
): TablesState {
  const key = datasetIds.join(",");
  const [answer, setAnswer] = useState<{
    key: string;
    state: TablesState;
  } | null>(null);

  useEffect(() => {
    const ids = key === "" ? [] : key.split(",");
    const controller = new AbortController();
    const setState = (state: TablesState) => setAnswer({ key, state });
    Promise.all(
      ids.map(async (id) => ({
        id,
        outcome: await gateway.readTables(id, controller.signal),
      })),
    )
      .then((results) => {
        if (controller.signal.aborted) return;
        setState({
          status: "read",
          tables: results.flatMap(({ outcome }) =>
            outcome.kind === "read" ? outcome.tables : [],
          ),
          failedDatasetIds: results
            .filter(({ outcome }) => outcome.kind === "failed")
            .map(({ id }) => id),
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState({ status: "read", tables: [], failedDatasetIds: ids });
        }
      });
    return () => controller.abort();
  }, [gateway, key]);

  return answer !== null && answer.key === key ? answer.state : LOADING;
}

/**
 * How a dataset is named in lists: its name, plus a short ID when another
 * selected dataset has the same name (dev has several called "Era5land").
 */
export function datasetLabels(
  tables: readonly QueryableTable[],
): Map<string, string> {
  const idsByName = new Map<string, Set<string>>();
  for (const table of tables) {
    idsByName.set(
      table.datasetName,
      (idsByName.get(table.datasetName) ?? new Set()).add(table.datasetId),
    );
  }
  const labels = new Map<string, string>();
  for (const table of tables) {
    const shared = (idsByName.get(table.datasetName)?.size ?? 0) > 1;
    labels.set(
      table.datasetId,
      shared
        ? `${table.datasetName} · ${table.datasetId.slice(0, 8)}`
        : table.datasetName,
    );
  }
  return labels;
}

/** The tables as the editor lists and marks them. */
export function editorTableOptions(
  tables: readonly QueryableTable[],
  labels: ReadonlyMap<string, string>,
): SqlTableOption[] {
  return tables.map((table) => {
    const name = table.sqlNames.at(-1) ?? table.name;
    return {
      label: table.name,
      datasetName: labels.get(table.datasetId) ?? table.datasetName,
      identifier: `"${name.replaceAll('"', '""')}"`,
      tableKey: table.key,
      columns: table.columns,
    };
  });
}

/** The table each SQL name is bound to, for the editor's marks. */
export function boundTables(
  rows: readonly BindingRow[],
): Record<string, string | null> {
  return Object.fromEntries(
    rows
      .filter((row) => !row.selectedInEditor)
      .map((row) => [row.name, row.table?.key ?? null]),
  );
}
