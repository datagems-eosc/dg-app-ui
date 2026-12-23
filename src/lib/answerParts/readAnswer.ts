import type { AnswerPart, TableData } from "@/types/chat";
import {
  partsToShow,
  type ReadAnswer,
  toMarkdownPart,
  toTablePart,
} from "./parts";

interface AnswerEntry {
  status?: unknown;
  process?: { sql?: { query?: unknown; pattern?: unknown } };
  result?: {
    kind?: unknown;
    table?: TableData;
    markdown?: unknown;
    sources?: unknown;
  };
}

const isFailedStatus = (status: unknown): boolean =>
  status === 1 ||
  (typeof status === "string" && status.toLowerCase() === "error");

function readTable(entry: AnswerEntry): AnswerPart | null {
  const { query, pattern } = entry.process?.sql ?? {};
  const sql = [query, pattern].find((text) => typeof text === "string");
  return toTablePart(entry.result?.table, sql);
}

const READERS = new Map<unknown, (entry: AnswerEntry) => AnswerPart | null>([
  [0, () => ({ type: "noRows" })],
  [1, readTable],
  [2, (entry) => toMarkdownPart(entry.result?.markdown)],
]);

function readEntry(entry: AnswerEntry | null): AnswerPart | null {
  const result = entry?.result;
  if (!entry || !result) return null;
  if (result.kind == null) return result.table ? readTable(entry) : null;
  const readKind = READERS.get(result.kind);
  return readKind ? readKind(entry) : { type: "unsupported" };
}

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

const entryKinds = (entries: Array<AnswerEntry | null>): number[] =>
  entries
    .map((entry) => entry?.result?.kind)
    .filter((kind) => typeof kind === "number");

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
    parts: partsToShow(read),
    hasMissingPart: read.includes(null),
    sourceIds: [...new Set(sourceIds)],
    hasFailed: isFailedStatus(result.status),
    error: null,
    logDetails: { kinds: entryKinds(entries) },
  };
}
