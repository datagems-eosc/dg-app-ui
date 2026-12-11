import type { FeatureMetric, Passage } from "./parse";
import type { AnalysisComponents } from "./runStore";

export interface AnalysisExportInput {
  query: string;
  components: AnalysisComponents;
  passages: Passage[];
  exportedAt: Date;
}

type FeatureName = "term_frequency" | "sentiment_profile" | "collocations";

const FEATURE_BY_COMPONENT: [keyof AnalysisComponents, FeatureName][] = [
  ["termFrequency", "term_frequency"],
  ["sentimentProfile", "sentiment_profile"],
  ["collocations", "collocations"],
];

const requestedFeatures = (components: AnalysisComponents): FeatureName[] =>
  FEATURE_BY_COMPONENT.filter(([component]) => components[component]).map(
    ([, feature]) => feature,
  );

const bySimilarity = (passages: Passage[]): Passage[] =>
  [...passages].sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0));

const featureValue = (features: FeatureMetric | null, name: FeatureName) =>
  features?.[name] ?? null;

const passageRecord = (
  passage: Passage,
  index: number,
  features: FeatureName[],
) => ({
  passage: index + 1,
  dataset_id: passage.datasetId ?? null,
  object_id: passage.objectId ?? null,
  entry_id: passage.entryId ?? null,
  title: passage.title ?? null,
  year: passage.year ?? null,
  language: passage.language ?? null,
  file_name: passage.fileName ?? null,
  similarity: passage.similarity ?? null,
  text: passage.content ?? null,
  ...Object.fromEntries(
    features.map((name) => [name, featureValue(passage.features, name)]),
  ),
});

export type AnalysisFileFormat = "json" | "csv";

const twoDigits = (value: number): string => String(value).padStart(2, "0");

const localDate = (date: Date): string =>
  `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;

export const analysisFileName = (
  exportedAt: Date,
  format: AnalysisFileFormat,
): string => `language-analysis-${localDate(exportedAt)}.${format}`;

type CsvValue = string | number | null | undefined;

const SOURCE_COLUMNS = [
  "passage",
  "dataset_id",
  "object_id",
  "entry_id",
  "title",
  "year",
  "language",
  "file_name",
  "similarity",
  "text",
];

const SENTIMENT_FIELDS = [
  "label",
  "polarity_score",
  "subjectivity_score",
  "positive_terms",
  "negative_terms",
  "neutral_terms",
  "total_terms",
] as const;

const FEATURE_COLUMNS: Record<FeatureName, string[]> = {
  term_frequency: ["term_frequency"],
  sentiment_profile: SENTIMENT_FIELDS.map((field) => `sentiment_${field}`),
  collocations: ["collocations"],
};

const termFrequencyCell = (features: FeatureMetric | null): CsvValue =>
  features?.term_frequency
    ?.map((entry) => `${entry.term ?? ""}: ${entry.count ?? ""}`)
    .join("; ");

const collocationsCell = (features: FeatureMetric | null): CsvValue =>
  features?.collocations
    ?.map(
      (entry) =>
        `${(entry.terms ?? []).join(" ")}: ${entry.count ?? ""} (${entry.association_score ?? ""})`,
    )
    .join("; ");

const sentimentCells = (features: FeatureMetric | null): CsvValue[] =>
  SENTIMENT_FIELDS.map((field) => features?.sentiment_profile?.[field]);

const FEATURE_CELLS: Record<
  FeatureName,
  (features: FeatureMetric | null) => CsvValue[]
> = {
  term_frequency: (features) => [termFrequencyCell(features)],
  sentiment_profile: sentimentCells,
  collocations: (features) => [collocationsCell(features)],
};

const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",;\t\r\n]/;

const csvCell = (value: CsvValue): string => {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return String(value);
  const guarded = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(guarded)
    ? `"${guarded.replaceAll('"', '""')}"`
    : guarded;
};

const csvRow = (values: CsvValue[]): string => values.map(csvCell).join(",");

const CSV_BOM = "﻿";

export const buildAnalysisCsv = ({
  components,
  passages,
}: AnalysisExportInput): string => {
  const features = requestedFeatures(components);
  const header = [
    ...SOURCE_COLUMNS,
    ...features.flatMap((name) => FEATURE_COLUMNS[name]),
  ];
  const rows = bySimilarity(passages).map((passage, index) => [
    index + 1,
    passage.datasetId,
    passage.objectId,
    passage.entryId,
    passage.title,
    passage.year,
    passage.language,
    passage.fileName,
    passage.similarity,
    passage.content,
    ...features.flatMap((name) => FEATURE_CELLS[name](passage.features)),
  ]);
  return CSV_BOM + [header, ...rows].map(csvRow).join("\r\n");
};

export interface AnalysisFile {
  content: string;
  type: string;
  name: string;
}

export const analysisFile = (
  input: AnalysisExportInput,
  format: AnalysisFileFormat,
): AnalysisFile => ({
  content:
    format === "json" ? buildAnalysisJson(input) : buildAnalysisCsv(input),
  type: format === "json" ? "application/json" : "text/csv;charset=utf-8",
  name: analysisFileName(input.exportedAt, format),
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
