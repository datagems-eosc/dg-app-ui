"use client";

import { AnswerDataPanel } from "@ui/chat/answer/AnswerDataPanel";
import { downloadChartImage } from "@ui/chat/answer/downloads";
import { Database, Download, FileText, Plus } from "lucide-react";
import Link from "next/link";
import type React from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { InlineNotice, Notice } from "@/components/ui/Notice";
import { Select } from "@/components/ui/Select";
import { SqlEditor } from "@/components/ui/SqlEditor";
import { WorkingStatus } from "@/components/ui/WorkingStatus";
import { APP_ROUTES } from "@/config/appUrls";
import { interpretAnswerData } from "@/lib/answerData/interpret";
import { saveOriginalFile } from "@/lib/fileDownload";
import { withReference } from "@/lib/gatewayError";
import type { CsvTable } from "@/lib/powerSearch/csv";
import type { PowerSearchGateway } from "@/lib/powerSearch/gateway";
import {
  type BindingBlocker,
  type BindingRow,
  bindTables,
  closeTableMatch,
  findLimitIssues,
  findTableReferences,
  type LimitWarning,
  type SqlTableSelection,
} from "@/lib/powerSearch/sqlBinding";
import type { QueryableTable } from "@/lib/powerSearch/tables";
import type { TableData } from "@/types/chat";
import type { PowerSearchAccess } from "./usePowerSearchAccess";

const PREVIEW_ROWS = 50;
/**
 * The Gateway does not say whether the header counts as a preview line nor
 * how many rows the result has. Two extra lines tell a result of exactly
 * `PREVIEW_ROWS` rows from a longer one under either reading.
 */
const PREVIEW_LINES = PREVIEW_ROWS + 2;

const LIMIT_TEXT: Record<LimitWarning, string> = {
  "set-operation":
    "Plain UNION, INTERSECT and EXCEPT aren't supported yet. Put each SELECT in brackets and use UNION ALL.",
  "select-star": "SELECT * isn't supported yet. List the columns you need.",
};

/** What a failed run most likely tripped on, when the service gave no reason. */
const FAILURE_TEXT: Record<LimitWarning, string> = {
  "set-operation":
    "Plain UNION isn't supported yet: put each SELECT in brackets and use UNION ALL.",
  "select-star": "SELECT * isn't supported yet: list the columns you need.",
};

const TABLE_PICKING_HINT =
  "Type @ after FROM or JOIN to pick a table from your selected datasets.";

const BINDING_BLOCKER_TEXT: Record<BindingBlocker, string> = {
  "pending-mention": "Finish choosing a table in the SQL.",
  "unsupported-source":
    "Use table names in FROM and JOIN, or type @ to choose a table.",
  "conflicting-file":
    "This query uses the same table from different sources. Use one dataset and connection for that table.",
  "no-table": `No table in the SQL yet. ${TABLE_PICKING_HINT}`,
};

type TablesState =
  | { status: "loading" }
  | { status: "read"; tables: QueryableTable[]; failedDatasetIds: string[] };

const LOADING: TablesState = { status: "loading" };
const NO_TABLES: QueryableTable[] = [];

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
      /** Seconds from Run to the returned run. */
      seconds?: number;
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

function TableRow({
  row,
  tables,
  labels,
  onChoose,
}: {
  row: BindingRow;
  tables: QueryableTable[];
  labels: ReadonlyMap<string, string>;
  onChoose: (key: string) => void;
}) {
  const close =
    row.status === "unmatched" ? closeTableMatch(row.name, tables) : undefined;
  const groups = useMemo(() => {
    const byDataset = new Map<string, QueryableTable[]>();
    for (const table of tables) {
      byDataset.set(table.datasetId, [
        ...(byDataset.get(table.datasetId) ?? []),
        table,
      ]);
    }
    return [...byDataset].map(([datasetId, items]) => ({
      label: labels.get(datasetId) ?? datasetId,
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
  }, [tables, labels]);

  let problem: React.ReactNode = null;
  if (row.selectedInEditor && !row.table) {
    problem = (
      <InlineNotice
        tone="caution"
        title="This table is no longer available. Choose it again in the SQL."
      />
    );
  } else if (row.status === "needs-choice" && tables.length > 0) {
    problem = (
      <InlineNotice tone="caution" title="Choose from the available tables." />
    );
  } else if (row.status === "ambiguous") {
    problem = (
      <InlineNotice
        tone="caution"
        title={`In ${row.candidates.length} selected datasets. Choose one.`}
      />
    );
  } else if (close) {
    problem = (
      <div className="flex flex-wrap items-center gap-2">
        <InlineNotice tone="caution" title="Not found." />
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
      <div className="space-y-1.5">
        <InlineNotice tone="caution" title="Isn't in your selected datasets." />
        <p className="text-descriptions-12-regular text-gray-650">
          The answer may have used a dataset you haven’t selected. Add the
          dataset that holds this table, and it is matched automatically.{" "}
          <Link
            href={APP_ROUTES.BROWSE}
            className="text-sky-650 underline-offset-2 hover:underline"
          >
            Find datasets
          </Link>
        </p>
      </div>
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
            placeholder="Choose a table"
          />
        )}
        {row.table && (
          <p className="truncate pl-3 text-descriptions-12-regular text-gray-650">
            {labels.get(row.table.datasetId) ?? row.table.datasetName}
          </p>
        )}
        {problem}
      </div>
    </div>
  );
}

/** One quiet line when every table is bound: table · dataset, and Change. */
function ReadsFromLine({
  rows,
  labels,
  onChange,
}: {
  rows: BindingRow[];
  labels: ReadonlyMap<string, string>;
  onChange: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-body-14-regular text-gray-650">
      Reads from
      {rows.map((row) =>
        row.table ? (
          <span
            key={row.id}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 text-descriptions-12-regular text-slate-850"
          >
            <code className="font-mono">{row.table.name}</code>·{" "}
            {labels.get(row.table.datasetId) ?? row.table.datasetName}
          </span>
        ) : null,
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="shadow-none"
        onClick={onChange}
      >
        Change
      </Button>
    </div>
  );
}

function RunResult({
  run,
  outdated,
  onDownload,
  downloadState,
  warnings,
}: {
  run: Exclude<Run, { status: "idle" }>;
  outdated: boolean;
  onDownload: () => void;
  downloadState: "idle" | "pending" | "failed";
  warnings: readonly LimitWarning[];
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

  let announcement = "";
  let content;
  switch (run.status) {
    case "running":
      content = (
        <WorkingStatus
          messages={[
            "Running the query",
            "Still running. Large tables take longer",
          ]}
          repeat={false}
          elapsed
        />
      );
      break;
    case "refused":
      announcement = "Query refused: no access.";
      content = (
        <Notice
          tone="problem"
          title="No access to run this query"
          body="Ask an administrator for power-search access to these datasets."
          wrap="words"
        />
      );
      break;
    case "signed-out":
      announcement = "Query not run: your session has ended.";
      content = (
        <Notice
          tone="problem"
          title="Your session has ended"
          body="Sign in again, then run the query."
          wrap="words"
        />
      );
      break;
    case "failed":
      announcement = "Query failed.";
      content = (
        <Notice
          tone="problem"
          title="The query didn't run"
          body={withReference(
            run.reason ??
              (warnings.length > 0
                ? FAILURE_TEXT[warnings[0]]
                : "The service didn't say why. Check the SQL and the limits above, then try again."),
            run.reference,
          )}
        />
      );
      break;
    case "ran":
      if (run.preview === "loading") {
        content = (
          <InlineNotice tone="neutral" active title="Loading the preview…" />
        );
      } else if (run.preview === "failed") {
        announcement = "Query ran: the preview didn't load.";
        content = (
          <Notice
            tone="caution"
            title="The query ran, but the preview didn't load"
            actions={downloadButton}
          />
        );
      } else if (run.preview.table.rows.length === 0) {
        announcement = "Query ran: no rows returned.";
        content = <Notice tone="neutral" title="No rows returned." />;
      } else {
        const data = interpretAnswerData(toTableData(run.preview.table), {
          numericStrings: true,
        });
        announcement = run.preview.cut
          ? `Query ran: first ${PREVIEW_ROWS} rows shown.`
          : `Query ran: ${rowCount(run.preview)}.`;
        content = data ? (
          <div className="space-y-2">
            <AnswerDataPanel
              data={data}
              title="Run result"
              detail={[
                run.preview.cut ? `first ${PREVIEW_ROWS} shown` : null,
                run.seconds === undefined
                  ? null
                  : `${run.seconds.toFixed(1)} s`,
              ]
                .filter(Boolean)
                .join(" · ")}
              onDownloadCsv={onDownload}
              onDownloadChart={(chart) =>
                downloadChartImage(chart, data.dateRange)
              }
            />
            <p className="text-descriptions-12-regular text-gray-650">
              Not saved to the conversation. Download CSV gets the full result;
              the table shows the first {PREVIEW_ROWS} rows.
            </p>
          </div>
        ) : (
          <Notice tone="neutral" title="No rows returned." />
        );
      }
      break;
  }

  return (
    <div className="space-y-3">
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {outdated && (
        <InlineNotice tone="caution" title="The SQL changed since this run." />
      )}
      {content}
      {downloadState === "failed" && (
        <InlineNotice tone="problem" title="Download failed." />
      )}
    </div>
  );
}

interface SqlQueryRunnerProps {
  /** The SQL generated for the answer. */
  sql: string;
  datasetIds: readonly string[];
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
    body: "Running SQL needs power-search access on every dataset it reads. Ask an administrator, then check again.",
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
  const [insertVersion, setInsertVersion] = useState(0);
  const [insertTip, setInsertTip] = useState(false);
  const [showTables, setShowTables] = useState(false);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [run, setRun] = useState<Run>({ status: "idle" });
  const [downloadState, setDownloadState] = useState<
    "idle" | "pending" | "failed"
  >("idle");
  const operation = useRef<AbortController | null>(null);
  const downloadOperation = useRef<AbortController | null>(null);
  const tablesState = useQueryableTables(gateway, datasetIds);
  const tables = tablesState.status === "read" ? tablesState.tables : NO_TABLES;
  const labels = useMemo(() => datasetLabels(tables), [tables]);
  const tableOptions = useMemo(
    () =>
      tables.map((table) => {
        const name = table.sqlNames.at(-1) ?? table.name;
        return {
          label: table.name,
          datasetName: labels.get(table.datasetId) ?? table.datasetName,
          identifier: `"${name.replaceAll('"', '""')}"`,
          tableKey: table.key,
        };
      }),
    [tables, labels],
  );

  useEffect(
    () => () => {
      operation.current?.abort();
      downloadOperation.current?.abort();
    },
    [],
  );

  const failedCount =
    tablesState.status === "read" ? tablesState.failedDatasetIds.length : 0;
  const binding = useMemo(
    () =>
      bindTables(draft, tables, choices, selections, {
        catalogueComplete: failedCount === 0,
      }),
    [draft, tables, choices, selections, failedCount],
  );
  const signature = JSON.stringify([draft, binding.request]);
  const { blocked, warnings } = useMemo(() => findLimitIssues(draft), [draft]);
  const request =
    access.status === "granted" && !blocked ? binding.request : null;
  const running =
    run.status === "running" ||
    (run.status === "ran" && run.preview === "loading");

  const start = async () => {
    if (!request || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setDownloadState("idle");
    setRun({ status: "running", signature });
    const startedAt = performance.now();
    try {
      const outcome = await gateway.evaluate(request, controller.signal);
      const seconds = (performance.now() - startedAt) / 1000;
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
      setRun({
        status: "ran",
        signature,
        id: outcome.id,
        seconds,
        preview: "loading",
      });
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
        seconds,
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
  // A shown result carries its own title and note in the answer panel.
  const resultInPanel =
    run.status === "ran" &&
    typeof run.preview === "object" &&
    run.preview.table.rows.length > 0;
  const allBound =
    binding.rows.length > 0 &&
    binding.rows.every((row) => row.table !== null && !row.selectedInEditor);
  const blockedReason =
    tablesState.status === "read" && !noDatasets && binding.blocker
      ? BINDING_BLOCKER_TEXT[binding.blocker]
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
          insertTableVersion={insertVersion}
          onInsertTable={(inserted) => setInsertTip(!inserted)}
        />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div id={`${editorId}-limits`} className="min-w-0 flex-1 space-y-1">
            {blocked ? (
              <InlineNotice
                tone="caution"
                title="Run a single SELECT that reads data. Start with SELECT or WITH, and omit INTO."
              />
            ) : warnings.length > 0 ? (
              warnings.map((warning) => (
                <InlineNotice
                  key={warning}
                  tone="caution"
                  title={LIMIT_TEXT[warning]}
                />
              ))
            ) : (
              <p className="text-descriptions-12-regular text-gray-650">
                One SELECT. Subqueries and WITH work. Not supported yet: SELECT
                * and plain UNION.
                {tableOptions.length > 0 ? ` ${TABLE_PICKING_HINT}` : null}
              </p>
            )}
            {insertTip ? (
              <InlineNotice
                tone="neutral"
                title="Put the cursor after FROM or JOIN, then choose Insert table."
              />
            ) : null}
          </div>
          <div className="-my-1 flex shrink-0 gap-1">
            {tableOptions.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setInsertVersion((current) => current + 1)}
              >
                <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Insert table
              </Button>
            ) : null}
            {draft !== sql || selections.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shadow-none"
                onClick={() => {
                  setSql({ draft: sql, selections: [] });
                  setChoices({});
                  setInsertTip(false);
                  setResetVersion((current) => current + 1);
                }}
              >
                Reset to original
              </Button>
            ) : null}
          </div>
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
            {binding.blocker === "no-table" && (
              <p className="text-body-14-regular text-gray-650">
                {BINDING_BLOCKER_TEXT["no-table"]}
              </p>
            )}
            {allBound && !showTables ? (
              <ReadsFromLine
                rows={binding.rows}
                labels={labels}
                onChange={() => setShowTables(true)}
              />
            ) : (
              binding.rows.map((row) => (
                <TableRow
                  key={row.id}
                  row={row}
                  tables={tables}
                  labels={labels}
                  onChoose={(key) =>
                    setChoices((current) => ({ ...current, [row.name]: key }))
                  }
                />
              ))
            )}
          </>
        )}
      </section>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
        {access.status === "checking" ? (
          <div className="sm:mr-auto">
            <InlineNotice tone="neutral" active title="Checking your access…" />
          </div>
        ) : blockedReason && binding.blocker !== "no-table" ? (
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
          busy={running}
          aria-describedby={run.status === "idle" ? undefined : resultId}
        >
          Run query
        </Button>
      </div>

      {run.status === "idle" ? null : (
        <section
          id={resultId}
          aria-label="Run result"
          className="space-y-3 border-t border-slate-200 pt-4"
        >
          {resultInPanel ? null : (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h4
                  id={`${resultId}-title`}
                  className="text-body-14-semibold text-slate-850"
                >
                  Run result
                </h4>
                <p className="text-descriptions-12-regular text-gray-650">
                  Not saved to the conversation
                </p>
              </div>
            </>
          )}
          <RunResult
            run={run}
            outdated={run.status !== "running" && run.signature !== signature}
            onDownload={download}
            downloadState={downloadState}
            warnings={warnings}
          />
        </section>
      )}
    </div>
  );
}
