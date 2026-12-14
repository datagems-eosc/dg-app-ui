"use client";

import { AnswerDataPanel } from "@ui/chat/answer/AnswerDataPanel";
import { downloadChartImage } from "@ui/chat/answer/downloads";
import { Download } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { InlineNotice, Notice } from "@/components/ui/Notice";
import { SqlEditor } from "@/components/ui/SqlEditor";
import { WorkingStatus } from "@/components/ui/WorkingStatus";
import { uniqueColumnNames } from "@/lib/answerData/csv";
import { interpretAnswerData } from "@/lib/answerData/interpret";
import { saveOriginalFile } from "@/lib/fileDownload";
import type { ErrorChainEntry, ShownError } from "@/lib/gatewayError";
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
import { type ColumnUse, findColumnUses } from "@/lib/powerSearch/sqlColumns";
import type { QueryableTable } from "@/lib/powerSearch/tables";
import { tableFit } from "@/lib/powerSearch/tables";
import type { TableData } from "@/types/chat";
import {
  boundTables,
  datasetLabels,
  editorTableOptions,
  useQueryableTables,
} from "./queryableTables";
import { ReadsFrom } from "./ReadsFrom";
import { SqlEditingHelp } from "./SqlEditingHelp";
import { TableChoice } from "./TableChoice";
import type { PowerSearchAccess } from "./usePowerSearchAccess";

const NO_TABLES: QueryableTable[] = [];
const NO_USES: readonly ColumnUse[] = [];

const PREVIEW_ROWS = 500;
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
      genericReason?: boolean;
      chain?: readonly ErrorChainEntry[];
    }
  | {
      status: "ran";
      signature: string;
      id: string;
      /** Seconds from Run to the returned run. */
      seconds: number;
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

const toTableData = (table: CsvTable): TableData => {
  // Cells are keyed by column name, so a repeated name ("tmean" from two
  // joined tables) gets a suffix instead of hiding the first column.
  const names = uniqueColumnNames(table.columns);
  return {
    columns: names.map((name, index) => ({ columnNumber: index + 1, name })),
    rows: table.rows.map((row, rowIndex) => ({
      rowNumber: rowIndex + 1,
      cells: names.map((column, index) => ({
        column,
        value: row[index] ?? "",
      })),
    })),
  };
};

const failureMessage = (
  run: Extract<Run, { status: "failed" }>,
  warnings: readonly LimitWarning[],
): ShownError => {
  const limitHint = warnings.length > 0 ? FAILURE_TEXT[warnings[0]] : null;
  const serviceReason =
    run.genericReason && limitHint !== null ? null : run.reason;
  if (serviceReason !== null) return { text: serviceReason, chain: run.chain };
  const text =
    limitHint ??
    "The service didn't say why. Check the SQL and the limits above, then try again.";
  return run.reference === null ? { text } : { text, reference: run.reference };
};

const rowsLabel = (count: number) => `${count} ${count === 1 ? "row" : "rows"}`;

/** What still keeps Run off when no blocker applies: a table to bind. */
function unboundReason(
  rows: readonly BindingRow[],
  tables: readonly QueryableTable[],
  usesByName: ReadonlyMap<string, readonly ColumnUse[]>,
): string | null {
  // A name with a close match is a choice ("Use …"), not a missing dataset.
  const missing = rows.find(
    (row) =>
      row.status === "unmatched" &&
      closeTableMatch(row.name, [...tables], usesByName.get(row.name)) ===
        undefined,
  );
  if (missing) return `To run, add the dataset that holds ${missing.name}.`;
  const open = rows.filter((row) => row.table === null);
  if (open.length === 0) return null;
  return `To run, choose a table for ${open.map((row) => row.name).join(", ")}.`;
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
  // A result shown in the answer panel carries its own title and note.
  let inPanel = false;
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
          body={<ErrorMessage error={failureMessage(run, warnings)} />}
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
        const shown = run.preview.cut
          ? `first ${PREVIEW_ROWS} rows`
          : rowsLabel(run.preview.table.rows.length);
        announcement = `Query ran: ${shown}.`;
        inPanel = data !== null;
        content = data ? (
          <div className="space-y-2">
            <AnswerDataPanel
              data={data}
              title="Run result"
              rowsLabel={shown}
              detail={`${run.seconds.toFixed(1)} s`}
              onDownloadCsv={onDownload}
              onDownloadChart={(chart) =>
                downloadChartImage(chart, data.dateRange)
              }
            />
            <p className="text-descriptions-12-regular text-gray-650">
              Not saved to the conversation. Download CSV gets the full result;
              the table and chart show the first {PREVIEW_ROWS} rows.
            </p>
          </div>
        ) : (
          <Notice
            tone="caution"
            title="The result couldn't be shown. Download CSV gets it."
            actions={downloadButton}
          />
        );
      }
      break;
  }

  return (
    <div className="space-y-3">
      {inPanel ? null : (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h4 className="text-body-14-semibold text-slate-850">Run result</h4>
          <p className="text-descriptions-12-regular text-gray-650">
            Not saved to the conversation
          </p>
        </div>
      )}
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
  const [showTables, setShowTables] = useState(false);
  // A choice made in the form keeps the form open, so the choice stays in view.
  const [chosenInForm, setChosenInForm] = useState(false);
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
    () => editorTableOptions(tables, labels),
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
  const usesByName = useMemo(() => {
    const references = findTableReferences(draft);
    const byName = new Map<string, ColumnUse[]>();
    for (const [index, uses] of findColumnUses(draft)) {
      const name = references[index]?.choiceKey;
      if (name !== undefined)
        byName.set(name, [...(byName.get(name) ?? []), ...uses]);
    }
    return byName;
  }, [draft]);
  const bound = useMemo(() => boundTables(binding.rows), [binding.rows]);
  const missingColumns = useMemo(
    () =>
      new Map(
        binding.rows.flatMap((row) => {
          const fit = row.table
            ? tableFit(row.table, usesByName.get(row.name) ?? [])
            : null;
          return fit && fit.missing.length > 0 ? [[row.id, fit.missing]] : [];
        }),
      ),
    [binding.rows, usesByName],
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
  const allBound =
    binding.rows.length > 0 && binding.rows.every((row) => row.table !== null);
  const compact =
    tablesState.status === "read" && allBound && !showTables && !chosenInForm;
  const blockedReason =
    tablesState.status !== "read" || noDatasets
      ? null
      : binding.blocker
        ? BINDING_BLOCKER_TEXT[binding.blocker]
        : unboundReason(binding.rows, tables, usesByName);
  const edited = draft !== sql || selections.length > 0;
  const readsFrom = (
    <ReadsFrom
      rows={binding.rows}
      labels={labels}
      missing={missingColumns}
      onChange={() => setShowTables(true)}
    />
  );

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
    // In the phone sheet the column fills the screen and Run sits at the end.
    <div className="space-y-5 max-sm:flex max-sm:flex-1 max-sm:flex-col">
      <div className="space-y-2">
        <div className="flex min-h-8 items-center justify-between gap-2">
          <p
            id={`${editorId}-label`}
            className="text-descriptions-12-regular text-gray-650"
          >
            <b className="text-body-14-medium text-gray-750">SQL</b>
            {edited ? " · edited" : null}
          </p>
          {edited ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="shadow-none"
              onClick={() => {
                setSql({ draft: sql, selections: [] });
                setChoices({});
                setChosenInForm(false);
                setResetVersion((current) => current + 1);
              }}
            >
              Reset to original
            </Button>
          ) : null}
        </div>
        <SqlEditor
          label="SQL"
          value={draft}
          onChange={(draft, selections = []) => {
            setSql({ draft, selections });
            setChosenInForm(false);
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
          describedBy={`${editorId}-limits ${editorId}-help`}
          tableOptions={tableOptions}
          bound={bound}
          resetVersion={resetVersion}
        />
        <div id={`${editorId}-limits`} className="space-y-1">
          {blocked ? (
            <InlineNotice
              tone="caution"
              title="Run a single SELECT that reads data. Start with SELECT or WITH, and omit INTO."
            />
          ) : (
            warnings.map((warning) => (
              <InlineNotice
                key={warning}
                tone="caution"
                title={LIMIT_TEXT[warning]}
              />
            ))
          )}
        </div>
        <SqlEditingHelp describedById={`${editorId}-help`} />
      </div>

      <section className="space-y-3 empty:hidden" aria-label="Tables">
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
            {compact && blockedReason ? (
              readsFrom
            ) : !compact && binding.rows.length > 0 ? (
              <>
                <p className="text-body-14-regular text-gray-650">
                  <b className="text-body-14-medium text-gray-750">
                    {allBound
                      ? "Tables to run on."
                      : "Choose the tables to run on."}
                  </b>{" "}
                  The SQL names tables but not the dataset they come from.
                </p>
                {binding.rows.map((row) => (
                  <TableChoice
                    key={row.id}
                    row={row}
                    tables={tables}
                    labels={labels}
                    uses={usesByName.get(row.name) ?? NO_USES}
                    onChoose={(key) => {
                      setChoices((current) => ({
                        ...current,
                        [row.name]: key,
                      }));
                      setChosenInForm(true);
                    }}
                  />
                ))}
                {allBound ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setShowTables(false);
                      setChosenInForm(false);
                    }}
                  >
                    Done
                  </Button>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </section>

      {/* On a phone (editor sheet) the Run bar stays at the bottom. */}
      <div className="flex flex-col-reverse gap-3 max-sm:sticky max-sm:mt-auto max-sm:bottom-0 max-sm:z-10 max-sm:-mx-4 max-sm:border-t max-sm:border-slate-200 max-sm:bg-white max-sm:px-4 max-sm:py-3 sm:flex-row sm:items-center sm:justify-end">
        {access.status === "checking" ? (
          <div className="sm:mr-auto">
            <InlineNotice tone="neutral" active title="Checking your access…" />
          </div>
        ) : blockedReason && binding.blocker !== "no-table" ? (
          <p className="text-body-14-regular text-gray-650 sm:mr-auto">
            {blockedReason}
          </p>
        ) : compact ? (
          <div className="min-w-0 sm:mr-auto">{readsFrom}</div>
        ) : null}
        <Button
          type="button"
          variant="primary"
          size="md"
          onClick={start}
          disabled={request === null}
          busy={running}
          aria-describedby={run.status === "idle" ? undefined : resultId}
          className="shrink-0"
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
