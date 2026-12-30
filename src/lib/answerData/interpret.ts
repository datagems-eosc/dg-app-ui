/**
 * The one interpretation of an answer table that the table, chart, value card
 * and downloads share. Pure: it reads the returned cells and never formats
 * for display, so downloads always see the original values.
 */
import type { TableData } from "@/types/chat";
import {
  columnLabel,
  isTimeColumnName,
  type TemperatureUnit,
  temperatureUnit,
} from "./columns";
import { parseTimeColumn, parseTimeValue, type TimeValue } from "./timeValue";

export type ColumnKind = "time" | "number" | "text";

export interface AnswerColumn {
  name: string;
  label: string;
  kind: ColumnKind;
  unit: TemperatureUnit | null;
}

export interface AnswerRow {
  rowNumber: number;
  /** Cells by column name; a missing cell has no key. */
  cells: Record<string, unknown>;
}

export interface ChartPoint {
  rowNumber: number;
  time: TimeValue;
  /** Null marks a gap in that column's line. */
  values: Record<string, number | null>;
}

export interface AnswerData {
  /** Every returned column, in returned order. */
  columns: AnswerColumn[];
  /** Every returned row, in returned order. */
  rows: AnswerRow[];
  timeColumn: string | null;
  /** Numeric columns other than the time column, in returned order. */
  numericColumns: string[];
  /** Rows with a readable, unique time, in time order. */
  points: ChartPoint[];
  canChart: boolean;
  notPlotted: { unreadableTime: number; duplicateTime: number };
  dateRange: { first: TimeValue; last: TimeValue } | null;
  /** One row with one column: shown as a value. */
  single: { column: AnswerColumn; value: unknown } | null;
}

export interface InterpretOptions {
  /** Read numbers written as text, as in a CSV preview. */
  numericStrings?: boolean;
  namesAsLabels?: boolean;
}

const MIN_CHART_POINTS = 2;
/**
 * A number written as text: no leading zeros (codes such as "00123" stay
 * text) and at most 15 digits before the point (longer IDs stay text).
 */
const NUMBER_TEXT = /^-?(0|[1-9]\d{0,14})(\.\d+)?([eE][-+]?\d+)?$/;

/** Cells by column name; a missing cell has no key. */
export function cellsByColumn(
  row: TableData["rows"][number],
): Record<string, unknown> {
  // No prototype: a column named "__proto__" or "constructor" stays a cell.
  const cells: Record<string, unknown> = Object.create(null);
  for (const cell of Array.isArray(row?.cells) ? row.cells : []) {
    if (cell && typeof cell.column === "string") {
      cells[cell.column] = cell.value;
    }
  }
  return cells;
}

const isMissing = (value: unknown) =>
  value === undefined || value === null || value === "";

/** A finite number, or a number written as text when `numericStrings` is on. */
export function numberOf(
  value: unknown,
  numericStrings: boolean,
): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (
    numericStrings &&
    typeof value === "string" &&
    NUMBER_TEXT.test(value.trim())
  ) {
    return Number(value.trim());
  }
  return null;
}

/**
 * The column read as time: one whose values are all strict ISO times, or a
 * time-named one with at least one readable value. With several, a
 * time-named one wins; still several means none.
 */
function findTimeColumn(names: string[], rows: AnswerRow[]): string | null {
  const candidates = names.filter((name) => {
    const present = rows
      .map((row) => row.cells[name])
      .filter((v) => !isMissing(v));
    const readable = present.filter((v) => parseTimeValue(v) !== null).length;
    // One readable time is enough to show dates; the chart needs two.
    if (readable === 0) return false;
    return isTimeColumnName(name) || readable === present.length;
  });
  if (candidates.length <= 1) return candidates[0] ?? null;
  const named = candidates.filter(isTimeColumnName);
  return named.length === 1 ? named[0] : null;
}

export function interpretAnswerData(
  tableData: TableData | undefined,
  { numericStrings = false, namesAsLabels = false }: InterpretOptions = {},
): AnswerData | null {
  if (
    !tableData ||
    !Array.isArray(tableData.columns) ||
    !Array.isArray(tableData.rows)
  ) {
    return null;
  }
  // Every answer with a table passes through here, so anything malformed
  // gives null (the answer says its table couldn't be shown) instead of
  // breaking the message.
  if (
    tableData.columns.length === 0 ||
    !tableData.columns.every(
      (column) => column !== null && typeof column?.name === "string",
    ) ||
    !tableData.rows.every((row) => row !== null && typeof row === "object")
  ) {
    return null;
  }

  const names = [...tableData.columns]
    .sort((a, b) => a.columnNumber - b.columnNumber)
    .map((column) => column.name);
  const rows: AnswerRow[] = tableData.rows.map((row) => ({
    rowNumber: row.rowNumber,
    cells: cellsByColumn(row),
  }));

  const timeColumn = findTimeColumn(names, rows);
  const columns: AnswerColumn[] = names.map((name) => {
    const present = rows
      .map((row) => row.cells[name])
      .filter((v) => !isMissing(v));
    const numeric =
      present.length > 0 &&
      present.every((v) => numberOf(v, numericStrings) !== null);
    return {
      name,
      label: namesAsLabels ? name : columnLabel(name),
      kind: name === timeColumn ? "time" : numeric ? "number" : "text",
      unit: temperatureUnit(name),
    };
  });
  const numericColumns = columns
    .filter((c) => c.kind === "number")
    .map((c) => c.name);

  const notPlotted = { unreadableTime: 0, duplicateTime: 0 };
  const points: ChartPoint[] = [];
  if (timeColumn) {
    const times = parseTimeColumn(rows.map((row) => row.cells[timeColumn]));
    rows.forEach((row, index) => {
      const time = times[index];
      if (time.status === "duplicate") notPlotted.duplicateTime += 1;
      else if (time.status !== "ok") notPlotted.unreadableTime += 1;
      else {
        const values: Record<string, number | null> = Object.create(null);
        for (const name of numericColumns) {
          values[name] = numberOf(row.cells[name], numericStrings);
        }
        points.push({ rowNumber: row.rowNumber, time: time.value, values });
      }
    });
    points.sort((a, b) => a.time.epochMs - b.time.epochMs);
  }

  const single =
    rows.length === 1 && columns.length === 1
      ? { column: columns[0], value: rows[0].cells[columns[0].name] }
      : null;

  return {
    columns,
    rows,
    timeColumn,
    numericColumns,
    points,
    canChart: points.length >= MIN_CHART_POINTS && numericColumns.length > 0,
    notPlotted,
    dateRange:
      points.length > 0
        ? { first: points[0].time, last: points[points.length - 1].time }
        : null,
    single,
  };
}
