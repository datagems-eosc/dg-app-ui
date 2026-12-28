"use client";

import { Button } from "@ui/Button";
import { Tooltip } from "@ui/Tooltip";
import { ChartLine, Code, Download, Hash, Table } from "lucide-react";
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { formatDateRange, formatValue } from "@/lib/answerData/format";
import type { AnswerData } from "@/lib/answerData/interpret";
import { AnswerChart, sharedUnit } from "./AnswerChart";
import { AnswerTable, type WrittenCells } from "./AnswerTable";
import { SeriesPicker } from "./SeriesPicker";
import { assignColors, MAX_SERIES } from "./seriesColors";

type View = "value" | "table" | "chart" | "sql";

export interface ChartDownload {
  svg: SVGSVGElement | null;
  title: string;
  legend: Array<{ label: string; color: string }>;
}

interface AnswerDataPanelProps {
  /** Null when the answer has SQL but no table. */
  data: AnswerData | null;
  /** The SQL view's content; no SQL view without it. */
  sqlView?: ReactNode;
  /** Leading title, e.g. "Run result". */
  title?: string;
  /** Replaces the row count in the header, e.g. "first 500 rows". */
  rowsLabel?: string;
  /** Extra header detail after the row count, e.g. the run time. */
  detail?: string;
  writtenCells?: WrittenCells;
  onDownloadCsv: () => void;
  onDownloadChart: (chart: ChartDownload) => void;
}

const VIEW_META: Record<View, { label: string; Icon: typeof Table }> = {
  value: { label: "Value", Icon: Hash },
  table: { label: "Table", Icon: Table },
  chart: { label: "Chart", Icon: ChartLine },
  sql: { label: "SQL", Icon: Code },
};

/** Every numeric column sharing a unit (up to five), otherwise the first one. */
function defaultDrawn(data: AnswerData | null): string[] {
  if (!data) return [];
  const numeric = data.columns.filter((column) => column.kind === "number");
  if (numeric.length === 0) return [];
  return sharedUnit(numeric) !== null ||
    numeric.every((c) => c.unit === numeric[0].unit)
    ? numeric.slice(0, MAX_SERIES).map((c) => c.name)
    : [numeric[0].name];
}

/**
 * Where the SQL view puts its actions (Edit query, Copy): the panel's top row,
 * while the SQL view is shown. Null when that row isn't there.
 */
export const AnswerPanelActions = createContext<HTMLElement | null>(null);

/**
 * One panel for an answer's data: the views that apply, always in the order
 * Table · Chart · SQL (Value instead of Table for a single value), a title
 * with rows and dates, and one download that follows the view.
 */
export function AnswerDataPanel({
  data,
  sqlView,
  title,
  rowsLabel,
  detail,
  writtenCells,
  onDownloadCsv,
  onDownloadChart,
}: AnswerDataPanelProps) {
  const views = useMemo<View[]>(() => {
    const list: View[] = [];
    if (data) list.push(data.single ? "value" : "table");
    if (data?.canChart) list.push("chart");
    if (sqlView !== undefined) list.push("sql");
    return list;
  }, [data, sqlView]);
  const [view, setView] = useState<View>(views[0]);
  const active = views.includes(view) ? view : views[0];
  // The SQL view mounts on first visit and then stays, so a draft survives
  // switching views.
  const [sqlVisited, setSqlVisited] = useState(active === "sql");
  if (active === "sql" && !sqlVisited) setSqlVisited(true);
  const [drawn, setDrawn] = useState<string[]>(() => defaultDrawn(data));
  const [colors, setColors] = useState(() =>
    assignColors(defaultDrawn(data), {}),
  );
  // New data (another answer, or a table arriving) starts from its defaults.
  const columnsKey = data?.numericColumns.join("\n") ?? "";
  const [drawnFor, setDrawnFor] = useState(columnsKey);
  if (drawnFor !== columnsKey) {
    const next = defaultDrawn(data);
    setDrawnFor(columnsKey);
    setDrawn(next);
    setColors(assignColors(next, {}));
  }
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const panelId = useId();

  const rowCount = data?.rows.length ?? 0;
  const range = data?.dateRange ? formatDateRange(data.dateRange) : null;
  const heading = data
    ? [
        title,
        rowsLabel ?? `${rowCount} ${rowCount === 1 ? "row" : "rows"}`,
        detail,
        range,
      ].filter(Boolean)
    : ["SQL behind this answer"];

  const changeDrawn = (next: string[]) => {
    setDrawn(next);
    setColors((current) => assignColors(next, current));
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const index = views.indexOf(active);
    const next =
      (index + (event.key === "ArrowRight" ? 1 : views.length - 1)) %
      views.length;
    setView(views[next]);
    tabs.current[next]?.focus();
  };

  const downloadChart = () =>
    onDownloadChart({
      svg: svgRef.current,
      title: heading.join(" · "),
      legend: (data?.columns ?? [])
        .filter((column) => drawn.includes(column.name))
        .map((column) => ({ label: column.label, color: colors[column.name] })),
    });

  const download =
    active === "chart"
      ? { label: "Download chart (PNG)", onClick: downloadChart }
      : active === "sql"
        ? null
        : { label: "Download CSV", onClick: onDownloadCsv };

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="@container flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 px-3 py-2.5 sm:pr-2.5">
        <div
          role="tablist"
          aria-label="Show as"
          className={`flex shrink-0 overflow-hidden rounded-lg border border-slate-350 ${
            views.length > 1 ? "w-full @[30.5rem]:w-auto" : ""
          }`}
        >
          {views.map((id, index) => {
            const { label, Icon } = VIEW_META[id];
            return (
              <button
                key={id}
                id={`${panelId}-${id}`}
                ref={(element) => {
                  tabs.current[index] = element;
                }}
                type="button"
                role="tab"
                aria-selected={active === id}
                aria-controls={panelId}
                tabIndex={active === id ? 0 : -1}
                onClick={() => setView(id)}
                onKeyDown={onTabKeyDown}
                className={`flex h-8 flex-1 items-center justify-center gap-1.5 px-2 text-body-14-medium @xs:px-3 @[30.5rem]:flex-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 [&+button]:border-l [&+button]:border-slate-350 ${
                  active === id
                    ? "bg-sky-950 text-white"
                    : "bg-white text-gray-750 hover:bg-slate-75"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>
        <p
          data-testid="answer-panel-title"
          className={`min-w-0 grow text-descriptions-12-regular text-gray-650 ${
            active === "sql"
              ? "@max-[30.5rem]:order-last @max-[30.5rem]:basis-full"
              : "basis-3/4 @[30.5rem]:basis-auto"
          }`}
        >
          {active === "sql" ? (
            <b className="text-body-14-medium text-gray-750">
              SQL behind this answer
            </b>
          ) : (
            <>
              <b className="text-body-14-medium text-gray-750">{heading[0]}</b>
              {heading.length > 1 ? ` · ${heading.slice(1).join(" · ")}` : ""}
            </>
          )}
        </p>
        {active === "sql" && (
          <div
            ref={setActions}
            className="ml-auto flex flex-wrap items-center gap-2 empty:hidden @max-[30.5rem]:has-[button+button]:w-full @max-[30.5rem]:has-[button+button]:[&>button]:flex-1 @max-[30.5rem]:has-[button+button]:[&>button]:px-2"
          />
        )}
        {download && (
          <div className="ml-auto">
            <Tooltip
              content={download.label}
              position="left"
              delay={200}
              showOnFocus
            >
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={download.label}
                onClick={download.onClick}
                className="items-center justify-center"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
              </Button>
            </Tooltip>
          </div>
        )}
      </div>
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={`${panelId}-${active}`}
        // Only the table needs its corners cut; lists opened in the other
        // views may reach past the bottom of the panel.
        className={
          active === "table" ? "overflow-hidden rounded-b-xl" : "px-3 pt-3 pb-2"
        }
      >
        {active === "value" && data?.single && (
          <p className="py-1 text-H2-24-semibold text-slate-850 tabular-nums">
            {writtenCells?.[0][0] ??
              (formatValue(data.single.column, data.single.value) || "—")}{" "}
            <span className="text-body-14-regular text-gray-650">
              {data.single.column.label}
            </span>
          </p>
        )}
        {active === "table" && data && (
          <AnswerTable data={data} writtenCells={writtenCells} />
        )}
        {active === "chart" && data && (
          <div className="flex flex-col gap-2">
            <SeriesPicker
              columns={data.columns}
              drawn={drawn}
              colors={colors}
              onChange={changeDrawn}
            />
            <AnswerChart
              data={data}
              drawn={drawn}
              colors={colors}
              svgRef={svgRef}
            />
          </div>
        )}
        {sqlVisited && (
          <div hidden={active !== "sql"}>
            <AnswerPanelActions.Provider
              value={active === "sql" ? actions : null}
            >
              {sqlView}
            </AnswerPanelActions.Provider>
          </div>
        )}
      </div>
    </div>
  );
}
