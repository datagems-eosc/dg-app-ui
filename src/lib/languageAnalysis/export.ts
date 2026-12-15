import type { FeatureMetric, Passage } from "./parse";
import type { AnalysisComponents } from "./runStore";

export interface AnalysisExportInput {
  query: string;
  components: AnalysisComponents;
  passages: Passage[];
  exportedAt: Date;
}

export type AnalysisFileFormat = "json" | "csv";

export interface AnalysisFile {
  content: string;
  type: string;
  name: string;
}

type FeatureName = "term_frequency" | "sentiment_profile" | "collocations";

const FEATURE_BY_COMPONENT = {
  termFrequency: "term_frequency",
  sentimentProfile: "sentiment_profile",
  collocations: "collocations",
} as const satisfies Record<keyof AnalysisComponents, FeatureName>;

const COMPONENTS = Object.keys(
  FEATURE_BY_COMPONENT,
) as (keyof AnalysisComponents)[];

const requestedFeatures = (components: AnalysisComponents): FeatureName[] =>
  COMPONENTS.filter((component) => components[component]).map(
    (component) => FEATURE_BY_COMPONENT[component],
  );

const bySimilarity = (passages: Passage[]): Passage[] =>
  [...passages].sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0));

interface SourceField {
  column: string;
  value: (passage: Passage, index: number) => string | number | undefined;
}

const SOURCE_FIELDS: SourceField[] = [
  { column: "passage", value: (_passage, index) => index + 1 },
  { column: "dataset_id", value: (passage) => passage.datasetId },
  { column: "object_id", value: (passage) => passage.objectId },
  { column: "entry_id", value: (passage) => passage.entryId },
  { column: "title", value: (passage) => passage.title },
  { column: "year", value: (passage) => passage.year },
  { column: "language", value: (passage) => passage.language },
  { column: "file_name", value: (passage) => passage.fileName },
  { column: "similarity", value: (passage) => passage.similarity },
  { column: "text", value: (passage) => passage.content },
];

const twoDigits = (value: number): string => String(value).padStart(2, "0");

const localDate = (date: Date): string =>
  `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;

export const analysisFileName = (
  exportedAt: Date,
  format: AnalysisFileFormat,
): string => `language-analysis-${localDate(exportedAt)}.${format}`;

const passageRecord = (
  passage: Passage,
  index: number,
  features: FeatureName[],
) => ({
  ...Object.fromEntries(
    SOURCE_FIELDS.map(({ column, value }) => [
      column,
      value(passage, index) ?? null,
    ]),
  ),
  ...Object.fromEntries(
    features.map((name) => [name, passage.features?.[name] ?? null]),
  ),
});

export const buildAnalysisJson = ({
  query,
  components,
  passages,
  exportedAt,
}: AnalysisExportInput): string => {
  const features = requestedFeatures(components);
  return JSON.stringify(
    {
      question: query,
      exported_at: exportedAt.toISOString(),
      features,
      passages: bySimilarity(passages).map((passage, index) =>
        passageRecord(passage, index, features),
      ),
    },
    null,
    2,
  );
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const recordsIn = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

const scalarText = (value: unknown): string =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";

const termFrequencyCell = (features: FeatureMetric | null): string =>
  recordsIn(features?.term_frequency)
    .map((entry) => `${scalarText(entry.term)}: ${scalarText(entry.count)}`)
    .join("; ");

const termsText = (terms: unknown): string =>
  Array.isArray(terms) ? terms.map(scalarText).filter(Boolean).join(" ") : "";

const collocationsCell = (features: FeatureMetric | null): string =>
  recordsIn(features?.collocations)
    .map((entry) => ({ entry, terms: termsText(entry.terms) }))
    .filter(({ terms }) => terms !== "")
    .map(
      ({ entry, terms }) =>
        `${terms}: ${scalarText(entry.count)} (${scalarText(entry.association_score)})`,
    )
    .join("; ");

const SENTIMENT_FIELDS = [
  "label",
  "polarity_score",
  "subjectivity_score",
  "positive_terms",
  "negative_terms",
  "neutral_terms",
  "total_terms",
] as const;

const sentimentCells = (features: FeatureMetric | null): unknown[] => {
  const profile = isRecord(features?.sentiment_profile)
    ? features.sentiment_profile
    : undefined;
  return SENTIMENT_FIELDS.map((field) => profile?.[field]);
};

interface FeatureCsv {
  columns: string[];
  cells: (features: FeatureMetric | null) => unknown[];
}

const FEATURE_CSV: Record<FeatureName, FeatureCsv> = {
  term_frequency: {
    columns: ["term_frequency"],
    cells: (features) => [termFrequencyCell(features)],
  },
  sentiment_profile: {
    columns: SENTIMENT_FIELDS.map((field) => `sentiment_${field}`),
    cells: sentimentCells,
  },
  collocations: {
    columns: ["collocations"],
    cells: (features) => [collocationsCell(features)],
  },
};

const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",;\t\r\n]/;

const csvCell = (value: unknown): string => {
  if (typeof value === "number")
    return Number.isFinite(value) ? String(value) : "";
  if (typeof value !== "string") return "";
  const guarded = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(guarded)
    ? `"${guarded.replaceAll('"', '""')}"`
    : guarded;
};

const csvRow = (values: unknown[]): string => values.map(csvCell).join(",");

const UTF8_BYTE_ORDER_MARK = "\uFEFF";

export const buildAnalysisCsv = ({
  components,
  passages,
}: AnalysisExportInput): string => {
  const features = requestedFeatures(components);
  const header = [
    ...SOURCE_FIELDS.map(({ column }) => column),
    ...features.flatMap((name) => FEATURE_CSV[name].columns),
  ];
  const rows = bySimilarity(passages).map((passage, index) => [
    ...SOURCE_FIELDS.map(({ value }) => value(passage, index)),
    ...features.flatMap((name) => FEATURE_CSV[name].cells(passage.features)),
  ]);
  return UTF8_BYTE_ORDER_MARK + [header, ...rows].map(csvRow).join("\r\n");
};

const FILE_FORMATS: Record<
  AnalysisFileFormat,
  { build: (input: AnalysisExportInput) => string; type: string }
> = {
  json: { build: buildAnalysisJson, type: "application/json" },
  csv: { build: buildAnalysisCsv, type: "text/csv;charset=utf-8" },
};

export const analysisFile = (
  input: AnalysisExportInput,
  format: AnalysisFileFormat,
): AnalysisFile => ({
  content: FILE_FORMATS[format].build(input),
  type: FILE_FORMATS[format].type,
  name: analysisFileName(input.exportedAt, format),
});
