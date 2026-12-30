"use client";

import { Info } from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  formatAxisClock,
  formatAxisMonth,
  formatAxisTime,
  formatDateRange,
  formatTime,
  formatValue,
  notPlottedNote,
} from "@/lib/answerData/format";
import type {
  AnswerColumn,
  AnswerData,
  ChartPoint,
} from "@/lib/answerData/interpret";

interface AnswerChartProps {
  data: AnswerData;
  /** Columns to draw, in returned order. */
  drawn: readonly string[];
  colors: Readonly<Record<string, string>>;
  svgRef?: Ref<SVGSVGElement>;
}

const PADDING = { left: 44, right: 10, top: 10, bottom: 26 };
const LABEL_SPACE = 96;
const MAX_POINT_MARKERS = 60;
const MAX_LINE_LABELS = 4;
const DEFAULT_WIDTH = 640;
const NARROW_WIDTH = 480;
const DAY_MS = 24 * 60 * 60 * 1000;
const NARROW_SPACE = " ";

/** The element's size; follows the element even when it is replaced. */
function useSize() {
  const [size, setSize] = useState({ width: DEFAULT_WIDTH, height: 0 });
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!element || typeof ResizeObserver === "undefined") return;
    observer.current = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0) setSize({ width, height });
    });
    observer.current.observe(element);
  }, []);
  return { ref, ...size };
}

/** Ticks on a 1/2/5 × 10ⁿ step, at most six of them; a flat line gets ±1. */
export function niceTicks(min: number, max: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (!(max > min)) {
    // Relative padding: ±1 is lost on values past about 1e16.
    const pad = Math.max(1, Math.abs(min) * 1e-6);
    return niceTicks(min - pad, max + pad);
  }
  const span = max - min;
  if (!Number.isFinite(span)) return [min, max];
  const magnitude = 10 ** Math.floor(Math.log10(span / 5));
  const step =
    [1, 2, 5, 10].map((f) => f * magnitude).find((s) => span / s <= 5) ??
    10 * magnitude;
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let index = 0; low + index * step <= high + step / 2; index += 1) {
    ticks.push(Number((low + index * step).toPrecision(12)));
  }
  return ticks;
}

const MONTH_LABEL_SPACE = 40;
const MONTH_STEPS = [1, 2, 3, 6, 12];

/** Every how many months a label fits at this width (1, 2, 3, 6 or 12; more for decades). */
export function monthTickStep(months: number, width: number): number {
  const fit = Math.max(1, Math.floor(width / MONTH_LABEL_SPACE));
  const needed = Math.ceil(months / fit);
  return (
    MONTH_STEPS.find((step) => step >= needed) ?? 12 * Math.ceil(needed / 12)
  );
}

/** The unit every drawn column shares, or null when they differ or have none. */
export function sharedUnit(
  columns: readonly AnswerColumn[],
): AnswerColumn["unit"] {
  const units = new Set(columns.map((column) => column.unit));
  return units.size === 1 ? [...units][0] : null;
}

function tickLabel(value: number, unit: AnswerColumn["unit"]): string {
  if (unit === "°C") return `${value}°`;
  if (unit === "K") return `${value} K`;
  const sign = value < 0 ? "-" : "";
  return Number.isInteger(value)
    ? sign +
        String(Math.abs(value)).replace(/\B(?=(\d{3})+(?!\d))/g, NARROW_SPACE)
    : String(value);
}

type TickMode = "month" | "clock" | "dayClock" | "day";

/** Which labels fit the span: months, clock times within a day, or days. */
function tickMode(points: ChartPoint[]): TickMode {
  const first = points[0].time;
  const span = points[points.length - 1].time.epochMs - first.epochMs;
  if (first.kind === "date" && span > 92 * DAY_MS) return "month";
  if (first.kind === "datetime") {
    const firstDay = Math.floor(first.epochMs / DAY_MS);
    const lastDay = Math.floor(points[points.length - 1].time.epochMs / DAY_MS);
    // Within one day the clock is enough; over a few days both are needed.
    if (firstDay === lastDay) return "clock";
    if (span <= 7 * DAY_MS) return "dayClock";
  }
  return "day";
}

function timeTicks(
  points: ChartPoint[],
  mode: TickMode,
  width: number,
): ChartPoint[] {
  const narrow = width < NARROW_WIDTH;
  if (mode === "month") {
    // Long series: the first point of each month, thinned to fit the width.
    const monthOf = (point: ChartPoint) => {
      const date = new Date(point.time.epochMs);
      return date.getUTCFullYear() * 12 + date.getUTCMonth();
    };
    const starts = points.filter(
      (point, index) =>
        index === 0 || monthOf(point) !== monthOf(points[index - 1]),
    );
    const step = monthTickStep(starts.length, width);
    return starts.filter((point) => monthOf(point) % step === 0);
  }
  const count = Math.min(points.length, narrow ? 4 : 5);
  return Array.from(
    { length: count },
    (_, i) => points[Math.round((i * (points.length - 1)) / (count - 1 || 1))],
  );
}

const TICK_LABEL: Record<TickMode, (point: ChartPoint) => string> = {
  month: (point) => formatAxisMonth(point.time),
  clock: (point) => formatAxisClock(point.time),
  dayClock: (point) =>
    `${formatAxisTime(point.time)} ${formatAxisClock(point.time)}`,
  day: (point) => formatAxisTime(point.time),
};

/** One column's line, split into segments at each missing value. */
function segments(
  points: readonly ChartPoint[],
  column: string,
): ChartPoint[][] {
  const result: ChartPoint[][] = [];
  let current: ChartPoint[] = [];
  for (const point of points) {
    if (point.values[column] === null) {
      if (current.length) result.push(current);
      current = [];
    } else {
      current.push(point);
    }
  }
  if (current.length) result.push(current);
  return result;
}

const shortLabel = (column: AnswerColumn) =>
  column.label.replace(/ \((°C|K)\)$/, "");

/**
 * Line chart of the returned rows: up to five columns on one axis, no
 * resampling, interpolation or summaries. A missing value breaks a line; the
 * table view carries the same data for anyone not using the chart.
 */
export function AnswerChart({ data, drawn, colors, svgRef }: AnswerChartProps) {
  const { ref, width, height: available } = useSize();
  const [active, setActive] = useState<number | null>(null);
  // Only keyboard moves are announced; hovering would flood a screen reader.
  const [announced, setAnnounced] = useState<number | null>(null);

  const columns = useMemo(
    () => data.columns.filter((column) => drawn.includes(column.name)),
    [data.columns, drawn],
  );
  const points = data.points;
  const unit = sharedUnit(columns);
  const narrow = width < NARROW_WIDTH;
  const labelled =
    !narrow && columns.length > 0 && columns.length <= MAX_LINE_LABELS;
  const right = PADDING.right + (labelled ? LABEL_SPACE : 0);
  const minHeight = narrow ? 200 : 240;
  const height = Math.max(minHeight, available);

  const values = points.flatMap((point) =>
    columns
      .map((column) => point.values[column.name])
      .filter((value): value is number => value !== null),
  );
  if (columns.length === 0 || values.length === 0 || points.length < 2) {
    return (
      <p className="px-1 py-6 text-center text-body-14-regular text-gray-650">
        Choose a column to draw.
      </p>
    );
  }

  const yTicks = niceTicks(Math.min(...values), Math.max(...values));
  const yMin = yTicks[0];
  const yMax = yTicks[yTicks.length - 1];
  const tFirst = points[0].time.epochMs;
  const tLast = points[points.length - 1].time.epochMs;
  const plotWidth = width - PADDING.left - right;
  const baseline = height - PADDING.bottom;
  const x = (epochMs: number) =>
    PADDING.left + ((epochMs - tFirst) / (tLast - tFirst || 1)) * plotWidth;
  const y = (value: number) =>
    PADDING.top +
    (1 - (value - yMin) / (yMax - yMin || 1)) * (baseline - PADDING.top);

  const mode = tickMode(points);
  const xTicks = timeTicks(points, mode, width);
  const activePoint = active === null ? null : points[active];
  const range = data.dateRange ? formatDateRange(data.dateRange, " to ") : "";
  const gaps = points.filter((point) =>
    columns.some((column) => point.values[column.name] === null),
  ).length;
  const note = notPlottedNote({ noValue: gaps, ...data.notPlotted });

  const nearestIndex = (svgX: number) => {
    let best = 0;
    for (let i = 1; i < points.length; i++) {
      if (
        Math.abs(x(points[i].time.epochMs) - svgX) <
        Math.abs(x(points[best].time.epochMs) - svgX)
      ) {
        best = i;
      }
    }
    return best;
  };

  const onMouseMove = (event: MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const scale = rect.width > 0 ? width / rect.width : 1;
    setActive(nearestIndex((event.clientX - rect.left) * scale));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = points.length - 1;
    const next: Record<string, number> = {
      ArrowRight: active === null ? 0 : Math.min(active + 1, last),
      ArrowLeft: active === null ? 0 : Math.max(active - 1, 0),
      Home: 0,
      End: last,
    };
    if (event.key in next) {
      event.preventDefault();
      setActive(next[event.key]);
      setAnnounced(next[event.key]);
    }
  };

  const describe = (point: ChartPoint) =>
    `${formatTime(point.time)}: ${columns
      .map(
        (column) =>
          `${column.label} ${formatValue(column, point.values[column.name]) || "no value"}`,
      )
      .join(", ")}`;

  return (
    <div className="flex min-w-0 grow flex-col gap-2">
      <div
        ref={ref}
        role="img"
        tabIndex={0}
        aria-label={`Line chart of ${columns.map((c) => c.label).join(", ")}, ${points.length} dates${
          range ? `, ${range}` : ""
        }`}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setActive(null);
          setAnnounced(null);
        }}
        className="relative grow rounded-md focus-visible:outline-2 focus-visible:outline-blue-500"
        style={{ minHeight }}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          // The SVG fills its container; its size never feeds back into
          // the measurement, so narrow screens do not widen the answer.
          className="absolute inset-0 h-full w-full overflow-visible"
          aria-hidden="true"
          onMouseMove={onMouseMove}
          onMouseLeave={() => setActive(null)}
          fontFamily="Geist, ui-sans-serif, system-ui, sans-serif"
        >
          {yTicks.map((tick) => (
            <g key={tick}>
              <line
                x1={PADDING.left}
                x2={width - right}
                y1={y(tick)}
                y2={y(tick)}
                stroke="#e2e8f0"
              />
              <text
                x={PADDING.left - 8}
                y={y(tick) + 4}
                textAnchor="end"
                fontSize={12}
                fill="#5b708f"
              >
                {tickLabel(tick, unit)}
              </text>
            </g>
          ))}
          {xTicks.map((point, index) => (
            <text
              key={point.time.epochMs}
              x={x(point.time.epochMs)}
              y={height - 6}
              textAnchor={
                index === 0
                  ? "start"
                  : index === xTicks.length - 1 && mode !== "month"
                    ? "end"
                    : "middle"
              }
              fontSize={12}
              fill="#5b708f"
            >
              {TICK_LABEL[mode](point)}
            </text>
          ))}
          {columns.map((column) => {
            const color = colors[column.name];
            const lines = segments(points, column.name);
            const last = [...points]
              .reverse()
              .find((p) => p.values[column.name] !== null);
            return (
              <g key={column.name}>
                {lines.map((segment) =>
                  segment.length > 1 ? (
                    <polyline
                      key={segment[0].time.epochMs}
                      data-series={column.name}
                      points={segment
                        .map(
                          (p) =>
                            `${x(p.time.epochMs)},${y(p.values[column.name] as number)}`,
                        )
                        .join(" ")}
                      fill="none"
                      stroke={color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ) : null,
                )}
                {(points.length <= MAX_POINT_MARKERS
                  ? points
                  : lines.filter((s) => s.length === 1).flat()
                )
                  .filter((p) => p.values[column.name] !== null)
                  .map((p) => (
                    <circle
                      key={p.time.epochMs}
                      cx={x(p.time.epochMs)}
                      cy={y(p.values[column.name] as number)}
                      r={2.75}
                      fill="#ffffff"
                      stroke={color}
                      strokeWidth={1.5}
                    />
                  ))}
                {labelled && last && (
                  <text
                    x={x(last.time.epochMs) + 8}
                    y={y(last.values[column.name] as number) + 4}
                    fontSize={12}
                    fill="#314158"
                  >
                    {shortLabel(column)}
                  </text>
                )}
              </g>
            );
          })}
          {activePoint && (
            <g>
              <line
                x1={x(activePoint.time.epochMs)}
                x2={x(activePoint.time.epochMs)}
                y1={PADDING.top}
                y2={baseline}
                stroke="#94a3b8"
                strokeDasharray="3 3"
              />
              {columns.map((column) =>
                activePoint.values[column.name] === null ? null : (
                  <circle
                    key={column.name}
                    cx={x(activePoint.time.epochMs)}
                    cy={y(activePoint.values[column.name] as number)}
                    r={4.5}
                    fill={colors[column.name]}
                    stroke="#ffffff"
                    strokeWidth={2}
                  />
                ),
              )}
            </g>
          )}
        </svg>
        {activePoint && (
          <div
            data-testid="chart-tooltip"
            className="pointer-events-none absolute min-w-40 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 shadow-s3"
            style={{
              left: Math.min(x(activePoint.time.epochMs) + 14, width - 190),
              top: PADDING.top,
            }}
          >
            <span className="block text-descriptions-12-regular text-gray-650">
              {formatTime(activePoint.time)}
            </span>
            {columns.map((column) => (
              <span
                key={column.name}
                className="flex items-center justify-between gap-4 text-body-14-regular text-gray-750"
              >
                <span className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2 w-2 rounded-[2px]"
                    style={{ backgroundColor: colors[column.name] }}
                  />
                  {shortLabel(column)}
                </span>
                <b className="text-body-14-medium text-slate-850">
                  {formatValue(column, activePoint.values[column.name]) || "—"}
                </b>
              </span>
            ))}
          </div>
        )}
      </div>
      <div role="status" className="sr-only">
        {announced !== null && points[announced]
          ? describe(points[announced])
          : ""}
      </div>
      {new Set(columns.map((column) => column.unit)).size > 1 && (
        <p className="flex items-start gap-1.5 text-descriptions-12-regular text-gray-650">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          These columns have different units, so they share a plain number axis.
        </p>
      )}
      {note && (
        <p className="flex items-start gap-1.5 text-descriptions-12-regular text-gray-650">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {note}
        </p>
      )}
    </div>
  );
}
