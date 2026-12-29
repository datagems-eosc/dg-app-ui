import { gatewayErrorFromAnswer } from "@/lib/gatewayError";
import type { AnswerPart, TableData } from "@/types/chat";
import {
  hasItems,
  namedDatasetIds,
  partsToShow,
  type ReadAnswer,
  toMarkdownPart,
  toTablePart,
  toTextPart,
} from "./parts";

export interface OutputsAnswer {
  status?: unknown;
  statusName?: unknown;
  outputs?: unknown;
  errors?: unknown;
}

interface Output {
  kind?: unknown;
  kindName?: unknown;
  sources?: unknown;
  text?: unknown;
  markdown?: unknown;
  table?: (Partial<TableData> & { sql?: unknown; datasetId?: unknown }) | null;
}

const enumName = (value: unknown, name: unknown): string | undefined =>
  [value, name].find((text) => typeof text === "string")?.toLowerCase();

const answerStatus = ({ status, statusName }: OutputsAnswer): string =>
  enumName(status, statusName) ?? (status == null ? "complete" : "unreadable");

const outputKind = (output: Output | null): string | undefined =>
  enumName(output?.kind, output?.kindName);

function readTable({ table }: Output): AnswerPart | null {
  const { sql, columns, rows } = table ?? {};
  return toTablePart({ columns, rows }, sql);
}

const READERS = new Map<
  string | undefined,
  (output: Output) => AnswerPart | null
>([
  ["markdown", ({ markdown }) => toMarkdownPart(markdown)],
  ["table", readTable],
  ["text", ({ text }) => toTextPart(text)],
  ["message", ({ text }) => toTextPart(text)],
]);

function readOutput(output: Output | null): AnswerPart | null {
  if (!output || typeof output !== "object") return null;
  const readKind = READERS.get(outputKind(output));
  return readKind ? readKind(output) : { type: "unsupported" };
}

const isMessage = (output: Output): boolean => outputKind(output) === "message";

const isTableWithoutColumns = (output: Output | null): boolean =>
  outputKind(output) === "table" && !Array.isArray(output?.table?.columns);

const LOGGED_KINDS = new Set<string | undefined>([
  ...READERS.keys(),
  "map",
  "suggesteddatasets",
  "unknown",
]);

function loggedKind(output: Output | null): string {
  const kind = outputKind(output);
  return kind && LOGGED_KINDS.has(kind) ? kind : "other";
}

function readSourceIds(
  dataOutputs: Output[],
  askedDatasetIds: string[],
): string[] {
  const named = dataOutputs.flatMap(({ sources, table }) => [
    ...namedDatasetIds(sources),
    ...namedDatasetIds([table]),
  ]);
  if (named.length > 0) return [...new Set(named)];
  return dataOutputs.length > 0 ? [...new Set(askedDatasetIds)] : [];
}

export function readOutputs(
  answer: OutputsAnswer,
  askedDatasetIds: string[],
): ReadAnswer {
  const outputs: Array<Output | null> = Array.isArray(answer.outputs)
    ? answer.outputs
    : [];
  const read = outputs.map(readOutput);
  const shownOutputs = outputs.filter(
    (output, index): output is Output =>
      read[index] !== null && read[index].type !== "unsupported",
  );

  const status = answerStatus(answer);
  const hasErrors = hasItems(answer.errors);
  const isExplained = status === "failed" && shownOutputs.some(isMessage);

  return {
    parts: partsToShow(read),
    hasMissingPart:
      hasErrors ||
      (status !== "complete" && !isExplained) ||
      read.includes(null) ||
      outputs.some(isTableWithoutColumns),
    sourceIds: readSourceIds(
      shownOutputs.filter((output) => !isMessage(output)),
      askedDatasetIds,
    ),
    hasFailed: hasErrors || status !== "complete",
    error: gatewayErrorFromAnswer(answer.errors),
    logDetails: { kinds: outputs.map(loggedKind) },
  };
}
