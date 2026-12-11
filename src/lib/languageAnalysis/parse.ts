export interface TermFrequencyEntry {
  term?: string;
  frequency?: number;
  count?: number;
}

export interface SentimentProfile {
  label?: string;
  positive_terms?: number;
  negative_terms?: number;
  neutral_terms?: number;
  total_terms?: number;
  polarity_score?: number;
  subjectivity_score?: number;
}

export interface Collocation {
  terms?: string[];
  count?: number;
  association_score?: number;
}

export interface FeatureMetric {
  dataset_id?: string;
  object_id?: string;
  similarity?: number;
  term_frequency?: TermFrequencyEntry[] | null;
  sentiment_profile?: SentimentProfile | null;
  collocations?: Collocation[] | null;
}

export interface Passage {
  content?: string;
  datasetId?: string;
  objectId?: string;
  similarity?: number;
  entryId?: string;
  title?: string;
  year?: string;
  language?: string;
  fileName?: string;
  features: FeatureMetric | null;
}

export interface LinguisticFeaturesResult {
  features: FeatureMetric[];
  passages: Passage[];
  conversationId: string | null;
  queryTime: number | null;
}

export interface UnrecognizedDiagnostic {
  keys: string[];
  unknownKeyCount: number;
  valueType: string;
}

export type LinguisticFeaturesOutcome =
  | { kind: "ok"; result: LinguisticFeaturesResult }
  | { kind: "unrecognized"; diagnostic: UnrecognizedDiagnostic };

const RESULT_KEYS = ["query_time", "results"];
const ENVELOPE_KEYS = ["conversationId", "result"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isAbsent = (value: unknown): value is null | undefined =>
  value === null || value === undefined;

const recordsOrEmpty = (
  value: unknown,
): Record<string, unknown>[] | undefined => {
  if (isAbsent(value)) return [];
  return Array.isArray(value) && value.every(isRecord) ? value : undefined;
};

const finiteNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const stringOf = (value: unknown): string | undefined => {
  if (typeof value === "string") return value;
  const number = finiteNumber(value);
  return number === undefined ? undefined : String(number);
};

const featuresOf = (raw: Record<string, unknown>): FeatureMetric | null => {
  const { term_frequency, sentiment_profile, collocations } = raw;
  if ([term_frequency, sentiment_profile, collocations].every(isAbsent)) {
    return null;
  }
  return {
    dataset_id: raw.dataset_id,
    object_id: raw.object_id,
    similarity: raw.similarity,
    term_frequency,
    sentiment_profile,
    collocations,
  } as FeatureMetric;
};

const toPassage = (raw: Record<string, unknown>): Passage => {
  const metadata = isRecord(raw.metadata) ? raw.metadata : {};
  return {
    content: typeof raw.content === "string" ? raw.content : undefined,
    datasetId: typeof raw.dataset_id === "string" ? raw.dataset_id : undefined,
    objectId: typeof raw.object_id === "string" ? raw.object_id : undefined,
    similarity: finiteNumber(raw.similarity),
    entryId: stringOf(metadata.id),
    title: stringOf(metadata.title),
    year: stringOf(metadata.year),
    language: stringOf(metadata.language),
    fileName:
      stringOf(metadata.file_name) ?? stringOf(metadata.original_filename),
    features: featuresOf(raw),
  };
};

const valueTypeOf = (value: unknown): string => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
};

export const INVALID_JSON_DIAGNOSTIC: UnrecognizedDiagnostic = {
  keys: [],
  unknownKeyCount: 0,
  valueType: "invalid-json",
};

const diagnoseByKnownKeysOnly = (raw: unknown): UnrecognizedDiagnostic => {
  if (!isRecord(raw)) {
    return { keys: [], unknownKeyCount: 0, valueType: valueTypeOf(raw) };
  }
  const keys: string[] = [];
  let unknownKeyCount = 0;
  const collect = (
    record: Record<string, unknown>,
    known: string[],
    prefix: string,
  ) => {
    for (const key of Object.keys(record)) {
      if (known.includes(key)) keys.push(`${prefix}${key}`);
      else unknownKeyCount += 1;
    }
  };
  collect(raw, ENVELOPE_KEYS, "");
  if (isRecord(raw.result)) collect(raw.result, RESULT_KEYS, "result.");
  return { keys: keys.sort(), unknownKeyCount, valueType: "object" };
};

const isEmptyOrHasResultKey = (value: Record<string, unknown>): boolean => {
  const keys = Object.keys(value);
  return keys.length === 0 || keys.some((key) => RESULT_KEYS.includes(key));
};

const resultOf = (
  raw: Record<string, unknown>,
): Record<string, unknown> | undefined =>
  isRecord(raw.result) && isEmptyOrHasResultKey(raw.result)
    ? raw.result
    : undefined;

export function parseLinguisticFeatures(
  raw: unknown,
): LinguisticFeaturesOutcome {
  const unrecognized = (): LinguisticFeaturesOutcome => ({
    kind: "unrecognized",
    diagnostic: diagnoseByKnownKeysOnly(raw),
  });

  if (!isRecord(raw)) return unrecognized();
  const result = resultOf(raw);
  if (!result) return unrecognized();
  const results = recordsOrEmpty(result.results);
  if (!results) return unrecognized();

  const passages = results.map(toPassage);
  return {
    kind: "ok",
    result: {
      passages,
      features: passages.flatMap((passage) =>
        passage.features ? [passage.features] : [],
      ),
      conversationId:
        typeof raw.conversationId === "string" ? raw.conversationId : null,
      queryTime: finiteNumber(result.query_time) ?? null,
    },
  };
}
