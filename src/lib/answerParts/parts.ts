import type { GatewayError } from "@/lib/gatewayError";
import type { AnswerPart, TableData } from "@/types/chat";

export interface ReadAnswer {
  parts: AnswerPart[];
  hasMissingPart: boolean;
  sourceIds: string[];
  hasFailed: boolean;
  error: GatewayError | null;
  logDetails: { kinds: Array<number | string> };
}

export const hasItems = (value: unknown): value is unknown[] =>
  Array.isArray(value) && value.length > 0;

const isEmptyList = (value: unknown): boolean =>
  Array.isArray(value) && value.length === 0;

export function toTablePart(
  table: Partial<TableData> | null | undefined,
  sql: unknown,
): AnswerPart | null {
  const sqlQuery = typeof sql === "string" ? sql.trim() : "";
  if (hasItems(table?.columns)) {
    return {
      type: "table",
      table: table as TableData,
      ...(sqlQuery && { sqlQuery }),
    };
  }
  if (sqlQuery) {
    return { type: "table", table: { columns: [], rows: [] }, sqlQuery };
  }
  return isEmptyList(table?.columns) && isEmptyList(table?.rows)
    ? { type: "noRows" }
    : null;
}

export const toMarkdownPart = (markdown: unknown): AnswerPart | null =>
  typeof markdown === "string" && markdown.trim()
    ? { type: "markdown", markdown }
    : null;

export const toTextPart = (text: unknown): AnswerPart | null =>
  typeof text === "string" && text.trim() ? { type: "text", text } : null;

export const namedDatasetIds = (sources: unknown): string[] =>
  Array.isArray(sources)
    ? sources
        .map((source) => source?.datasetId)
        .filter(
          (id): id is string => typeof id === "string" && id.trim() !== "",
        )
    : [];

const SHOWN_ONCE = new Set<AnswerPart["type"]>(["noRows", "unsupported"]);

const isFirstOrRepeatable = (
  part: AnswerPart,
  index: number,
  parts: AnswerPart[],
): boolean =>
  !SHOWN_ONCE.has(part.type) ||
  parts.findIndex(({ type }) => type === part.type) === index;

export const partsToShow = (read: Array<AnswerPart | null>): AnswerPart[] =>
  read.filter((part) => part !== null).filter(isFirstOrRepeatable);
