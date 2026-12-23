import { gatewayErrorFromAnswer } from "@/lib/gatewayError";
import type { AnswerPart, TableData } from "@/types/chat";
import {
  hasItems,
  partsToShow,
  type ReadAnswer,
  toMarkdownPart,
  toTablePart,
} from "./parts";

export interface Execution {
  status?: unknown;
  outputs?: unknown;
  errors?: unknown;
}

interface Output {
  type?: unknown;
  data?: unknown;
}

type TableOutputData = Partial<TableData> & {
  sql?: unknown;
  datasetId?: unknown;
};

const tableData = (output: Output): TableOutputData =>
  (output.data ?? {}) as TableOutputData;

function readTable(output: Output): AnswerPart | null {
  const { sql, columns, rows } = tableData(output);
  return toTablePart({ columns, rows }, sql);
}

const READERS = new Map<unknown, (output: Output) => AnswerPart | null>([
  ["markdown", (output) => toMarkdownPart(output.data)],
  ["table", readTable],
]);

function readOutput(output: Output | null): AnswerPart | null {
  if (!output || typeof output !== "object") return null;
  const readType = READERS.get(output.type);
  return readType ? readType(output) : { type: "unsupported" };
}

const isIncomplete = ({ status, errors }: Execution): boolean =>
  (status != null && status !== "complete") || hasItems(errors);

const isTableWithoutColumns = (output: Output | null): boolean =>
  output?.type === "table" && !Array.isArray(tableData(output).columns);

const KNOWN_UNSUPPORTED_TYPES = ["map", "suggestedDatasets"];
const LOGGED_TYPES = new Set<unknown>([
  ...READERS.keys(),
  ...KNOWN_UNSUPPORTED_TYPES,
]);

const loggedType = (output: Output | null): string =>
  LOGGED_TYPES.has(output?.type) ? String(output?.type) : "other";

function readSourceIds(
  shownOutputs: Output[],
  askedDatasetIds: string[],
): string[] {
  const named = shownOutputs
    .filter(({ type }) => type === "table")
    .map((output) => tableData(output).datasetId)
    .filter((id): id is string => typeof id === "string" && id.trim() !== "");
  if (named.length > 0) return [...new Set(named)];
  return shownOutputs.length > 0 ? [...new Set(askedDatasetIds)] : [];
}

export function readExecution(
  execution: Execution,
  askedDatasetIds: string[],
): ReadAnswer {
  const outputs: Array<Output | null> = Array.isArray(execution.outputs)
    ? execution.outputs
    : [];
  const read = outputs.map(readOutput);
  const shownOutputs = outputs.filter(
    (output, index): output is Output =>
      read[index] !== null && read[index].type !== "unsupported",
  );

  const hasFailed = isIncomplete(execution);

  return {
    parts: partsToShow(read),
    hasMissingPart:
      hasFailed || read.includes(null) || outputs.some(isTableWithoutColumns),
    sourceIds: readSourceIds(shownOutputs, askedDatasetIds),
    hasFailed,
    error: gatewayErrorFromAnswer(execution.errors),
    logDetails: { types: outputs.map(loggedType) },
  };
}
