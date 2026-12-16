import type { AnswerPart, TableData } from "@/types/chat";

export interface AnswerEntry {
  status?: unknown;
  process?: { sql?: { query?: unknown; pattern?: unknown } };
  result?: {
    kind?: unknown;
    table?: TableData;
    markdown?: unknown;
    sources?: unknown;
  };
}

export interface ReadAnswer {
  parts: AnswerPart[];
  hasMissingPart: boolean;
  sourceIds: string[];
}

export const isFailedStatus = (status: unknown): boolean =>
  status === 1 ||
  (typeof status === "string" && status.toLowerCase() === "error");

const isEmptyList = (value: unknown): boolean =>
  Array.isArray(value) && value.length === 0;

function readSql(entry: AnswerEntry): string | undefined {
  const { query, pattern } = entry.process?.sql ?? {};
  const sql = [query, pattern].find((text) => typeof text === "string");
  return (sql as string | undefined)?.trim() || undefined;
}

function readTable(entry: AnswerEntry): AnswerPart | null {
  const table = entry.result?.table;
  const sqlQuery = readSql(entry);
  if (table && Array.isArray(table.columns) && table.columns.length > 0) {
    return { type: "table", table, ...(sqlQuery && { sqlQuery }) };
  }
  if (sqlQuery) {
    return { type: "table", table: { columns: [], rows: [] }, sqlQuery };
  }
  return isEmptyList(table?.columns) && isEmptyList(table?.rows)
    ? { type: "noRows" }
    : null;
}

function readMarkdown(entry: AnswerEntry): AnswerPart | null {
  const markdown = entry.result?.markdown;
  return typeof markdown === "string" && markdown.trim()
    ? { type: "markdown", markdown }
    : null;
}

const READERS = new Map<unknown, (entry: AnswerEntry) => AnswerPart | null>([
  [0, () => ({ type: "noRows" })],
  [1, readTable],
  [2, readMarkdown],
]);

function readEntry(entry: AnswerEntry | null): AnswerPart | null {
  const result = entry?.result;
  if (!entry || !result) return null;
  if (result.kind == null) return result.table ? readTable(entry) : null;
  const readKind = READERS.get(result.kind);
  return readKind ? readKind(entry) : { type: "unsupported" };
}

const SHOWN_ONCE = new Set<AnswerPart["type"]>(["noRows", "unsupported"]);

const isFirstOrRepeatable = (
  part: AnswerPart,
  index: number,
  parts: AnswerPart[],
): boolean =>
  !SHOWN_ONCE.has(part.type) ||
  parts.findIndex(({ type }) => type === part.type) === index;

function readSourceIds(
  entry: AnswerEntry | null,
  askedDatasetIds: string[],
): string[] {
  const sources = entry?.result?.sources;
  if (!Array.isArray(sources)) return askedDatasetIds;
  return sources
    .map((source) => source?.datasetId)
    .filter((id) => typeof id === "string");
}

export function readAnswer(
  result: { status?: unknown; entries?: unknown },
  askedDatasetIds: string[],
): ReadAnswer {
  const entries: Array<AnswerEntry | null> = Array.isArray(result.entries)
    ? result.entries
    : [];
  const read = entries.map((entry) =>
    isFailedStatus(entry?.status ?? result.status) ? null : readEntry(entry),
  );
  const sourceIds = entries.flatMap((entry, index) => {
    const part = read[index];
    return part && part.type !== "unsupported"
      ? readSourceIds(entry, askedDatasetIds)
      : [];
  });

  return {
    parts: read.filter((part) => part !== null).filter(isFirstOrRepeatable),
    hasMissingPart: read.includes(null),
    sourceIds: [...new Set(sourceIds)],
  };
}
