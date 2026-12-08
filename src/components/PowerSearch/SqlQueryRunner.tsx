"use client";

import { DataTable } from "@ui/chat/DataTable";
import { Database, Download, FileText } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { InlineNotice, Notice } from "@/components/ui/Notice";
import { Select } from "@/components/ui/Select";
import { SqlEditor } from "@/components/ui/SqlEditor";
import { WorkingStatus } from "@/components/ui/WorkingStatus";
import { saveOriginalFile } from "@/lib/fileDownload";
import type { CsvTable } from "@/lib/powerSearch/csv";
import type { PowerSearchGateway } from "@/lib/powerSearch/gateway";
import {
  type BindingRow,
  bindTables,
  findLimitIssues,
  findTableReferences,
  type LimitIssue,
  type SqlTableSelection,
} from "@/lib/powerSearch/sqlBinding";
import type { QueryableTable } from "@/lib/powerSearch/tables";
import { revealBelow } from "@/lib/scrollReveal";
import type { TableData } from "@/types/chat";
import type { PowerSearchAccess } from "./usePowerSearchAccess";

const PREVIEW_ROWS = 50;
/**
 * The Gateway does not say whether the header counts as a preview line nor
 * how many rows the result has. Two extra lines tell a result of exactly
 * `PREVIEW_ROWS` rows from a longer one under either reading.
 */
const PREVIEW_LINES = PREVIEW_ROWS + 2;

const LIMIT_TEXT: Partial<Record<LimitIssue, string>> = {
  with: "uses WITH",
  "set-operation": "uses UNION, INTERSECT or EXCEPT",
  subquery: "has a subquery",
};

type TablesState =
  | { status: "loading" }
  | { status: "read"; tables: QueryableTable[]; failedDatasetIds: string[] };

const LOADING: TablesState = { status: "loading" };
const NO_TABLES: QueryableTable[] = [];

/** The tables of the current selection; loading until they are read for it. */
function useQueryableTables(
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

type Run =
  | { status: "idle" }
  | { status: "running"; signature: string }
  | { status: "refused"; signature: string }
  | { status: "signed-out"; signature: string }
  | {
      status: "failed";
      signature: string;
      reason: string | null;
      reference: string | null;
    }
  | {
      status: "ran";
      signature: string;
      id: string;
      preview: "loading" | "failed" | Preview;
    };

interface Preview {
  table: CsvTable;
  /** The result has more rows than the preview shows. */
  cut: boolean;
}

const toPreview = (table: CsvTable): Preview => ({
  table: { ...table, rows: table.rows.slice(0, PREVIEW_ROWS) },
  cut: table.rows.length > PREVIEW_ROWS,
});

const toTableData = (table: CsvTable): TableData => ({
  columns: table.columns.map((name, index) => ({
    columnNumber: index + 1,
    name,
  })),
  rows: table.rows.map((row, rowIndex) => ({
    rowNumber: rowIndex + 1,
    cells: table.columns.map((column, index) => ({
      column,
      value: row[index] ?? "",
    })),
  })),
});

const rowCount = (preview: Preview) =>
  preview.cut
    ? `First ${PREVIEW_ROWS} rows`
    : `${preview.table.rows.length} ${preview.table.rows.length === 1 ? "row" : "rows"}`;

/** What a screen reader hears when a run ends; the table itself is not read out. */
function outcomeAnnouncement(run: Run): string {
  switch (run.status) {
    case "refused":
      return "Query refused: no access.";
    case "signed-out":
      return "Query not run: your session has ended.";
    case "failed":
      return "Query failed.";
    case "ran":
      if (run.preview === "loading") return "";
      if (run.preview === "failed") {
        return "Query ran: the preview didn't load.";
      }
      if (run.preview.table.rows.length === 0) {
        return "Query ran: no rows returned.";
      }
      return run.preview.cut
        ? `Query ran: first ${PREVIEW_ROWS} rows shown.`
        : `Query ran: ${rowCount(run.preview)}.`;
    default:
      return "";
  }
}

const bindingProblem = (row: BindingRow) =>
  row.status === "ambiguous"
    ? `Found in ${row.candidates.length} datasets. Choose one.`
    : row.status === "unmatched"
      ? "Not found in the selected datasets."
      : null;

function TableRow({
  row,
  tables,
  onChoose,
}: {
  row: BindingRow;
  tables: QueryableTable[];
  onChoose: (key: string) => void;
}) {
  const problem =
    row.status === "needs-choice" && tables.length > 0
      ? "Choose from the available tables."
      : bindingProblem(row);
  const groups = useMemo(() => {
    const byDataset = new Map<string, QueryableTable[]>();
    for (const table of tables) {
      byDataset.set(table.datasetName, [
        ...(byDataset.get(table.datasetName) ?? []),
        table,
      ]);
    }
    return [...byDataset].map(([label, items]) => ({
      label,
      options: items.map((table) => ({
        value: table.key,
        label: table.name,
        icon:
          table.kind === "database" ? (
            <Database className="h-4 w-4" aria-hidden="true" />
          ) : (
            <FileText className="h-4 w-4" aria-hidden="true" />
          ),
      })),
    }));
  }, [tables]);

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
            placeholder="Choose a table"
          />
        )}
        {row.table && (
          <p className="truncate pl-3 text-descriptions-12-regular text-gray-650">
            {row.table.datasetName}
          </p>
        )}
        {row.selectedInEditor && !row.table ? (
          <InlineNotice
            tone="caution"
            title="This table is no longer available. Choose it again in the SQL."
          />
        ) : problem ? (
          <InlineNotice tone="caution" title={problem} />
        ) : null}
      </div>
    </div>
  );
}

function RunResult({
  run,
  outdated,
  onDownload,
  downloadState,
}: {
  run: Exclude<Run, { status: "idle" }>;
  outdated: boolean;
  onDownload: () => void;
  downloadState: "idle" | "pending" | "failed";
}) {
  const downloadButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={onDownload}
      disabled={downloadState === "pending"}
    >
      <Download className="mr-2 h-4 w-4" aria-hidden="true" />
      {downloadState === "pending" ? "Downloading CSV…" : "Download CSV"}
    </Button>
  );

  return (
    <div className="space-y-3">
      {outdated ? (
        <InlineNotice tone="caution" title="The SQL changed since this run." />
      ) : null}

      {run.status === "running" ? (
        <WorkingStatus
          messages={[
            "Running the query",
            "Still running. Large tables take longer",
          ]}
          repeat={false}
          elapsed
        />
      ) : null}

      {run.status === "refused" ? (
        <Notice
          tone="problem"
          title="No access to run this query"
          body="Ask a dataset manager for power-search access to these datasets."
          wrap="words"
        />
      ) : null}

      {run.status === "signed-out" ? (
        <Notice
          tone="problem"
          title="Your session has ended"
          body="Sign in again, then run the query."
          wrap="words"
        />
      ) : null}

      {run.status === "failed" ? (
        <Notice
          tone="problem"
          title="The query didn't run"
          body={
            <>
              <p>
                {run.reason ??
                  "The service didn't say why. Check the SQL and the limits above, then try again."}
              </p>
              {run.reference ? (
                <p className="text-descriptions-12-regular">
                  Reference: {run.reference.slice(0, 8)}
                </p>
              ) : null}
            </>
          }
        />
      ) : null}

      {run.status === "ran" && run.preview === "loading" ? (
        <InlineNotice tone="neutral" active title="Loading the preview…" />
      ) : null}

      {run.status === "ran" && run.preview === "failed" ? (
        <Notice
          tone="caution"
          title="The query ran, but the preview didn't load"
          actions={downloadButton}
        />
      ) : null}

      {run.status === "ran" &&
      typeof run.preview === "object" &&
      run.preview.table.rows.length === 0 ? (
        <Notice tone="neutral" title="No rows returned." />
      ) : null}

      {run.status === "ran" &&
      typeof run.preview === "object" &&
      run.preview.table.rows.length > 0 ? (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-body-14-regular text-gray-650">
              {rowCount(run.preview)}
            </p>
            {downloadButton}
          </div>
          <div className="-mt-1">
            <DataTable tableData={toTableData(run.preview.table)} verbatim />
          </div>
        </div>
      ) : null}

      {downloadState === "failed" ? (
        <InlineNotice tone="problem" title="Download failed." />
      ) : null}
    </div>
  );
}

interface SqlQueryRunnerProps {
  /** The SQL generated for the answer. */
  sql: string;
  datasetIds: readonly string[];
  selectedDatasetIds?: readonly string[];
  gateway: PowerSearchGateway;
  access: PowerSearchAccess;
  /** The Gateway refused a run: access may have changed. */
  onRefused: () => void;
}

const ACCESS_LOST: Record<
  Extract<PowerSearchAccess, { status: "denied" }>["reason"],
  { title: string; body: string }
> = {
  "not-granted": {
    title: "No power-search access to these datasets",
    body: "Running SQL needs power-search access on every dataset it reads. Ask a dataset manager, then check again.",
  },
  unreadable: {
    title: "Couldn't check your access",
    body: "Running SQL stays off until your power-search access is confirmed.",
  },
  "no-datasets": {
    title: "Select the datasets this query reads",
    body: "Power-search access is checked on the selected datasets.",
  },
};

/**
 * Edit the answer's SQL, bind each table to a file of the selected datasets
 * and run it as an ad-hoc query. The run and its result stay here: the
 * answer and the conversation are not changed.
 */
export function SqlQueryRunner({
  sql,
  datasetIds,
  selectedDatasetIds = datasetIds,
  gateway,
  access,
  onRefused,
}: SqlQueryRunnerProps) {
  const editorId = useId();
  const resultId = useId();
  const [{ draft, selections }, setSql] = useState<{
    draft: string;
    selections: readonly SqlTableSelection[];
  }>({ draft: sql, selections: [] });
  const [resetVersion, setResetVersion] = useState(0);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [run, setRun] = useState<Run>({ status: "idle" });
  const [downloadState, setDownloadState] = useState<
    "idle" | "pending" | "failed"
  >("idle");
  const operation = useRef<AbortController | null>(null);
  const downloadOperation = useRef<AbortController | null>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLElement>(null);
  const [revealRequest, setRevealRequest] = useState(0);
  const tablesState = useQueryableTables(gateway, datasetIds);
  const tables = tablesState.status === "read" ? tablesState.tables : NO_TABLES;
  const autocompleteTables = useMemo(
    () =>
      tables.filter((table) => selectedDatasetIds.includes(table.datasetId)),
    [tables, selectedDatasetIds],
  );
  const tableOptions = useMemo(
    () =>
      autocompleteTables.map((table) => {
        const name =
          table.kind === "csv"
            ? table.name.replace(/\.csv$/i, "") || table.name
            : table.name;
        return {
          label: table.name,
          datasetName: table.datasetName,
          identifier: `"${name.replaceAll('"', '""')}"`,
          tableKey: table.key,
        };
      }),
    [autocompleteTables],
  );

  useEffect(
    () => () => {
      operation.current?.abort();
      downloadOperation.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (revealRequest > 0 && resultRef.current && actionsRef.current) {
      revealBelow(resultRef.current, actionsRef.current);
    }
  }, [revealRequest]);

  const failedCount =
    tablesState.status === "read" ? tablesState.failedDatasetIds.length : 0;
  const binding = useMemo(
    () =>
      bindTables(draft, tables, choices, selections, {
        autocompleteTables,
        catalogueComplete: failedCount === 0,
      }),
    [draft, tables, choices, selections, autocompleteTables, failedCount],
  );
  const signature = JSON.stringify([draft, binding.request]);
  const limitIssues = useMemo(() => findLimitIssues(draft), [draft]);
  const unsupportedSql = limitIssues.some(
    (issue) =>
      issue === "not-select" ||
      issue === "several-statements" ||
      issue === "select-into",
  );
  const request =
    access.status === "granted" && !unsupportedSql ? binding.request : null;
  const running =
    run.status === "running" ||
    (run.status === "ran" && run.preview === "loading");

  const start = async () => {
    if (!request || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setDownloadState("idle");
    setRun({ status: "running", signature });
    setRevealRequest((count) => count + 1);
    try {
      const outcome = await gateway.evaluate(request, controller.signal);
      if (controller.signal.aborted) return;
      if (outcome.kind === "refused") {
        setRun({ status: "refused", signature });
        onRefused();
        return;
      }
      if (outcome.kind === "signed-out") {
        setRun({ status: "signed-out", signature });
        return;
      }
      if (outcome.kind === "failed") {
        setRun({ status: "failed", signature, ...outcome });
        return;
      }
      setRun({ status: "ran", signature, id: outcome.id, preview: "loading" });
      const preview = await gateway.preview(
        outcome.id,
        PREVIEW_LINES,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setRun({
        status: "ran",
        signature,
        id: outcome.id,
        preview: preview.kind === "read" ? toPreview(preview.table) : "failed",
      });
    } catch {
      if (!controller.signal.aborted) {
        setRun({ status: "failed", signature, reason: null, reference: null });
      }
    } finally {
      operation.current = null;
    }
  };

  const download = async () => {
    if (run.status !== "ran" || downloadOperation.current) return;
    const controller = new AbortController();
    downloadOperation.current = controller;
    setDownloadState("pending");
    try {
      const blob = await gateway.download(run.id, controller.signal);
      if (controller.signal.aborted) return;
      saveOriginalFile(blob, `query-result-${run.id}.csv`);
      setDownloadState("idle");
    } catch {
      if (!controller.signal.aborted) setDownloadState("failed");
    } finally {
      downloadOperation.current = null;
    }
  };

  const noDatasets = datasetIds.length === 0;
  const blockedReason =
    tablesState.status === "loading" || noDatasets
      ? null
      : binding.pendingMention
        ? "Finish choosing a table in the SQL."
        : binding.unsupportedSource
          ? "Use table names in FROM and JOIN, or type @ to choose a table."
          : binding.conflictingFile
            ? "This query uses the same table from different sources. Use one dataset and connection for that table."
            : binding.rows.length === 0
              ? "No table found in the SQL."
              : null;

  if (access.status === "denied") {
    const lost = ACCESS_LOST[access.reason];
    return (
      <Notice
        tone="caution"
        title={lost.title}
        body={lost.body}
        wrap="words"
        actions={
          access.reason === "no-datasets" ? undefined : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRefused}
            >
              Check again
            </Button>
          )
        }
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <SqlEditor
          label="SQL"
          value={draft}
          onChange={(draft, selections = []) => {
            setSql({ draft, selections });
            setChoices((current) => {
              if (Object.keys(current).length === 0) return current;
              const references = new Set(
                findTableReferences(draft).map(({ choiceKey }) => choiceKey),
              );
              return Object.fromEntries(
                Object.entries(current).filter(([name]) =>
                  references.has(name),
                ),
              );
            });
          }}
          onSubmit={start}
          describedBy={`${editorId}-limits`}
          tableOptions={tableOptions}
          resetVersion={resetVersion}
        />
        <div className="flex items-start justify-between gap-3">
          <div id={`${editorId}-limits`} className="min-w-0">
            {unsupportedSql ? (
              <InlineNotice
                tone="caution"
                title="Run a single SELECT that reads data. Remove any statements that change data or create tables."
              />
            ) : limitIssues.length > 0 ? (
              <InlineNotice
                tone="caution"
                title={`This query may not run: it ${limitIssues.map((issue) => LIMIT_TEXT[issue]).join(", ")}.`}
              />
            ) : (
              <p className="text-descriptions-12-regular text-gray-650">
                One SELECT on CSV files and database tables. No subqueries, WITH
                or UNION.
                {tableOptions.length > 0
                  ? " Type @ after FROM or JOIN to choose a table."
                  : null}
              </p>
            )}
          </div>
          {draft !== sql || selections.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-my-1 shrink-0 shadow-none"
              onClick={() => {
                setSql({ draft: sql, selections: [] });
                setChoices({});
                setResetVersion((current) => current + 1);
              }}
            >
              Reset to original
            </Button>
          ) : null}
        </div>
      </div>

      <section className="space-y-3" aria-labelledby={`${editorId}-tables`}>
        <h4
          id={`${editorId}-tables`}
          className="text-body-14-semibold text-slate-850"
        >
          Tables
        </h4>

        {noDatasets ? (
          <InlineNotice
            tone="caution"
            title="No dataset selected. Select the datasets this query reads."
          />
        ) : tablesState.status === "loading" ? (
          <InlineNotice tone="neutral" active title="Loading tables…" />
        ) : (
          <>
            {failedCount > 0 ? (
              <InlineNotice
                tone="caution"
                title={`Couldn't load the tables of ${failedCount === 1 ? "one dataset" : `${failedCount} datasets`}.`}
              />
            ) : null}
            {binding.rows.map((row) => (
              <TableRow
                key={row.id}
                row={row}
                tables={tables}
                onChoose={(key) =>
                  setChoices((current) => ({ ...current, [row.name]: key }))
                }
              />
            ))}
          </>
        )}
      </section>

      <div
        ref={actionsRef}
        className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end"
      >
        {access.status === "checking" ? (
          <div className="sm:mr-auto">
            <InlineNotice tone="neutral" active title="Checking your access…" />
          </div>
        ) : blockedReason ? (
          <p className="text-body-14-regular text-gray-650 sm:mr-auto">
            {blockedReason}
          </p>
        ) : null}
        <Button
          type="button"
          variant="primary"
          size="md"
          onClick={start}
          disabled={request === null}
          aria-disabled={running || undefined}
          className="aria-disabled:cursor-not-allowed aria-disabled:border-slate-75 aria-disabled:bg-slate-75 aria-disabled:!text-slate-450 aria-disabled:shadow-none aria-disabled:hover:bg-slate-75"
          aria-describedby={run.status === "idle" ? undefined : resultId}
        >
          Run query
        </Button>
      </div>

      {run.status === "idle" ? null : (
        <section
          ref={resultRef}
          id={resultId}
          aria-labelledby={`${resultId}-title`}
          className="space-y-3 border-t border-slate-200 pt-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h4
              id={`${resultId}-title`}
              className="text-body-14-semibold text-slate-850"
            >
              Query result
            </h4>
            <p className="text-descriptions-12-regular text-gray-650">
              Not saved to the conversation
            </p>
          </div>
          <p role="status" className="sr-only">
            {outcomeAnnouncement(run)}
          </p>
          <RunResult
            run={run}
            outdated={run.status !== "running" && run.signature !== signature}
            onDownload={download}
            downloadState={downloadState}
          />
        </section>
      )}
    </div>
  );
}
