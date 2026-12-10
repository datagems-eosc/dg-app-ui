/**
 * Language pilot — pure reader for the `POST /pilot/language/linguistic-features`
 * response (`dg-app-api` `LanguagePilot.cs`).
 *
 * Since dg-app-api #80 the Gateway wraps the analysis as
 * `{ result: { rag_output, features, used_chunks }, conversationId }`.
 * The bare form (no `result` wrapper) is still accepted for an older Gateway.
 */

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

/** One analysed chunk (`LanguagePilotResponse.Metric`). */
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
  /** Returned by the Gateway; kept for later use, never displayed. */
  conversationId: string | null;
  queryTime: number | null;
}

/**
 * Safe description of a response the reader could not use. Only keys from the
 * Gateway schema are named; any other key is counted, never named, because a
 * drifted response could carry corpus terms or identifiers as keys.
 */
export interface UnrecognizedDiagnostic {
  keys: string[];
  unknownKeyCount: number;
  valueType: string;
}

export type LinguisticFeaturesOutcome =
  | { kind: "ok"; result: LinguisticFeaturesResult }
  | { kind: "unrecognized"; diagnostic: UnrecognizedDiagnostic };

/** `LanguagePilotResponse` fields. */
const CURRENT_SHAPE_KEYS = ["features", "rag_output", "used_chunks"];
const JOINED_KEYS = ["results", "query_time"];
const ANALYSIS_KEYS = [...CURRENT_SHAPE_KEYS, ...JOINED_KEYS];
/** `SearchResult` fields plus the bare payload fields. */
const TOP_LEVEL_KEYS = ["result", "conversationId", ...ANALYSIS_KEYS];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `null` or absent: the Gateway omits null fields (`NullValueHandling.Ignore`); explicit `null` is accepted defensively. */
const isAbsent = (value: unknown): value is null | undefined =>
  value === null || value === undefined;

/** A list of objects, or empty when absent; `undefined` signals the wrong type. */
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

const toPassage = (
  raw: Record<string, unknown>,
  features: FeatureMetric | null,
): Passage => {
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
    features,
  };
};

const valueTypeOf = (value: unknown): string => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
};

/** Diagnostic for a stored entry that is not valid JSON. */
export const INVALID_JSON_DIAGNOSTIC: UnrecognizedDiagnostic = {
  keys: [],
  unknownKeyCount: 0,
  valueType: "invalid-json",
};

const diagnose = (raw: unknown): UnrecognizedDiagnostic => {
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
  collect(raw, TOP_LEVEL_KEYS, "");
  if (isRecord(raw.result)) collect(raw.result, ANALYSIS_KEYS, "result.");
  return { keys: keys.sort(), unknownKeyCount, valueType: "object" };
};

/**
 * A payload is recognized when it is empty or carries a `LanguagePilotResponse`
 * or joined-shape field. Empty counts because the Gateway omits null fields, so
 * an analysis with nothing in it arrives as `{}`; an object with only foreign
 * keys is a different contract and must not pass as "no results".
 */
const isAnalysisPayload = (value: Record<string, unknown>): boolean => {
  const keys = Object.keys(value);
  return keys.length === 0 || keys.some((key) => ANALYSIS_KEYS.includes(key));
};

/** The analysis payload: the envelope's `result`, or the bare object. */
const payloadOf = (
  raw: Record<string, unknown>,
): Record<string, unknown> | undefined => {
  const payload = "result" in raw ? raw.result : raw;
  return isRecord(payload) && isAnalysisPayload(payload) ? payload : undefined;
};

type PassagesAndFeatures = Pick<
  LinguisticFeaturesResult,
  "passages" | "features"
>;

const readCurrentShape = (
  payload: Record<string, unknown>,
): PassagesAndFeatures | undefined => {
  const ragOutput = payload.rag_output;
  if (!isAbsent(ragOutput) && !isRecord(ragOutput)) return undefined;
  const features = recordsOrEmpty(payload.features);
  const passages = recordsOrEmpty(ragOutput?.results);
  if (!features || !passages) return undefined;
  return {
    passages: passages.map((passage) => toPassage(passage, null)),
    features: features as FeatureMetric[],
  };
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

const readJoinedShape = (
  payload: Record<string, unknown>,
): PassagesAndFeatures | undefined => {
  const results = recordsOrEmpty(payload.results);
  if (!results) return undefined;
  const passages = results.map((result) =>
    toPassage(result, featuresOf(result)),
  );
  return {
    passages,
    features: passages.flatMap((passage) =>
      passage.features ? [passage.features] : [],
    ),
  };
};

export function parseLinguisticFeatures(
  raw: unknown,
): LinguisticFeaturesOutcome {
  const unrecognized = (): LinguisticFeaturesOutcome => ({
    kind: "unrecognized",
    diagnostic: diagnose(raw),
  });

  if (!isRecord(raw)) return unrecognized();
  const payload = payloadOf(raw);
  if (!payload) return unrecognized();

  const read = isAbsent(payload.results)
    ? readCurrentShape(payload)
    : readJoinedShape(payload);
  if (!read) return unrecognized();

  return {
    kind: "ok",
    result: {
      ...read,
      conversationId:
        typeof raw.conversationId === "string" ? raw.conversationId : null,
      queryTime: finiteNumber(payload.query_time) ?? null,
    },
  };
}
