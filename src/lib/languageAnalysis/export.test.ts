import { describe, expect, it } from "vitest";
import {
  analysisFileName,
  buildAnalysisCsv,
  buildAnalysisJson,
} from "./export";
import {
  DATASET_ID,
  ENTRY_ID,
  envelopedEmpty,
  envelopedWithData,
  PASSAGE_OBJECT_ID,
  passagesWithoutFeatures,
} from "./fixtures";
import {
  type FeatureMetric,
  type Passage,
  parseLinguisticFeatures,
} from "./parse";

const passagesOf = (raw: unknown): Passage[] => {
  const outcome = parseLinguisticFeatures(raw);
  if (outcome.kind !== "ok") throw new Error("expected a recognized payload");
  return outcome.result.passages;
};

const ALL_COMPONENTS = {
  termFrequency: true,
  sentimentProfile: true,
  collocations: true,
};

const EXPORTED_AT = new Date("2026-12-11T14:30:00.000Z");

const exportOf = (
  components = ALL_COMPONENTS,
  raw: unknown = envelopedWithData,
) => ({
  query: "Vienna and the Danube",
  components,
  passages: passagesOf(raw),
  exportedAt: EXPORTED_AT,
});

describe("buildAnalysisJson", () => {
  it("lists every passage by similarity with its source details and its own features", () => {
    expect(JSON.parse(buildAnalysisJson(exportOf()))).toEqual({
      question: "Vienna and the Danube",
      exported_at: "2026-12-11T14:30:00.000Z",
      features: ["term_frequency", "sentiment_profile", "collocations"],
      passages: [
        {
          passage: 1,
          dataset_id: DATASET_ID,
          object_id: "5f0c1d2e-0000-4000-8000-0000000000a2",
          entry_id: null,
          title: null,
          year: null,
          language: null,
          file_name: null,
          similarity: 0.88,
          text: "The old town of Vienna is a heritage site.",
          term_frequency: [{ term: "vienna", frequency: 0.017544, count: 1 }],
          sentiment_profile: {
            label: "positive",
            positive_terms: 3,
            negative_terms: 0,
            neutral_terms: 7,
            total_terms: 10,
            polarity_score: 0.6,
            subjectivity_score: 0.2,
          },
          collocations: [
            { terms: ["old", "town"], count: 1, association_score: 5.1 },
            { terms: ["heritage", "site"], count: 1, association_score: 3.2 },
          ],
        },
        {
          passage: 2,
          dataset_id: DATASET_ID,
          object_id: PASSAGE_OBJECT_ID,
          entry_id: ENTRY_ID,
          title: "Danube",
          year: "1911",
          language: "en",
          file_name: "danube.xml",
          similarity: 0.71,
          text: "Vienna lies on the Danube.",
          term_frequency: [
            { term: "vienna", frequency: 0.052632, count: 3 },
            { term: "danube", frequency: 0.035088, count: 2 },
          ],
          sentiment_profile: {
            label: "neutral",
            positive_terms: 2,
            negative_terms: 1,
            neutral_terms: 7,
            total_terms: 10,
            polarity_score: 0.2,
            subjectivity_score: 0.4,
          },
          collocations: [
            { terms: ["old", "town"], count: 2, association_score: 4.5 },
          ],
        },
      ],
    });
  });

  it("leaves out the features the run did not request", () => {
    const exported = JSON.parse(
      buildAnalysisJson(
        exportOf({
          termFrequency: false,
          sentimentProfile: true,
          collocations: false,
        }),
      ),
    );

    expect(exported.features).toEqual(["sentiment_profile"]);
    for (const passage of exported.passages) {
      expect(passage).not.toHaveProperty("term_frequency");
      expect(passage).not.toHaveProperty("collocations");
      expect(passage).toHaveProperty("sentiment_profile");
    }
  });

  it("gives a requested feature no value when the passage does not carry it", () => {
    const exported = JSON.parse(
      buildAnalysisJson(exportOf(ALL_COMPONENTS, passagesWithoutFeatures)),
    );

    expect(
      exported.passages.map((p: { object_id: string }) => p.object_id),
    ).toEqual(["5f0c1d2e-0000-4000-8000-0000000000a2", PASSAGE_OBJECT_ID]);
    for (const passage of exported.passages) {
      expect(passage.term_frequency).toBeNull();
      expect(passage.sentiment_profile).toBeNull();
      expect(passage.collocations).toBeNull();
    }
  });

  it("writes an empty passage list for a run without passages", () => {
    const exported = JSON.parse(
      buildAnalysisJson(exportOf(ALL_COMPONENTS, envelopedEmpty)),
    );

    expect(exported.passages).toEqual([]);
  });
});

const BOM = "\uFEFF";

const csvLines = (csv: string): string[] => csv.slice(BOM.length).split("\r\n");

const passageWith = (overrides: Partial<Passage>): Passage => ({
  content: "Vienna lies on the Danube.",
  datasetId: DATASET_ID,
  objectId: PASSAGE_OBJECT_ID,
  similarity: 0.5,
  features: null,
  ...overrides,
});

const csvOf = (passages: Passage[], components = ALL_COMPONENTS) =>
  buildAnalysisCsv({
    query: "Vienna",
    components,
    passages,
    exportedAt: EXPORTED_AT,
  });

describe("buildAnalysisCsv", () => {
  it("writes one row per passage by similarity, each with its own features", () => {
    const csv = buildAnalysisCsv(exportOf());

    expect(csv.startsWith(BOM)).toBe(true);
    expect(csvLines(csv)).toEqual([
      "passage,dataset_id,object_id,entry_id,title,year,language,file_name,similarity,text,term_frequency,sentiment_label,sentiment_polarity_score,sentiment_subjectivity_score,sentiment_positive_terms,sentiment_negative_terms,sentiment_neutral_terms,sentiment_total_terms,collocations",
      `1,${DATASET_ID},5f0c1d2e-0000-4000-8000-0000000000a2,,,,,,0.88,The old town of Vienna is a heritage site.,vienna: 1,positive,0.6,0.2,3,0,7,10,"old town: 1 (5.1); heritage site: 1 (3.2)"`,
      `2,${DATASET_ID},${PASSAGE_OBJECT_ID},${ENTRY_ID},Danube,1911,en,danube.xml,0.71,Vienna lies on the Danube.,"vienna: 3; danube: 2",neutral,0.2,0.4,2,1,7,10,old town: 2 (4.5)`,
    ]);
  });

  it("has no columns for the features the run did not request", () => {
    const [header] = csvLines(
      buildAnalysisCsv(
        exportOf({
          termFrequency: true,
          sentimentProfile: false,
          collocations: false,
        }),
      ),
    );

    expect(header).toBe(
      "passage,dataset_id,object_id,entry_id,title,year,language,file_name,similarity,text,term_frequency",
    );
  });

  it("leaves the cells empty when a passage carries no requested feature", () => {
    const [, row] = csvLines(csvOf([passageWith({})]));

    expect(row).toBe(
      `1,${DATASET_ID},${PASSAGE_OBJECT_ID},,,,,,0.5,Vienna lies on the Danube.,,,,,,,,,`,
    );
  });

  it("quotes cells with commas, double quotes and line breaks", () => {
    const [, row] = csvLines(
      csvOf([
        passageWith({ content: 'He said "Vienna, then Linz"\nand left.' }),
      ]),
    );

    expect(row).toContain(',"He said ""Vienna, then Linz""\nand left.",');
  });

  it.each([
    '=HYPERLINK("http://x")',
    "+1 town",
    "-Vienna",
    "@SUM(A1)",
    "\tVienna",
    "\rVienna",
  ])("keeps a spreadsheet from running %j as a formula", (content) => {
    const [, row] = csvLines(csvOf([passageWith({ content })]));
    const textCell = row.split(",0.5,")[1].split(",")[0];

    expect(textCell.replace(/^"/, "").startsWith(`'${content[0]}`)).toBe(true);
  });

  it.each(["Vienna;=SUM(1+2)", "Vienna\t=1+1"])(
    "quotes %j so a semicolon or tab separator cannot split it into a formula",
    (content) => {
      const [, row] = csvLines(csvOf([passageWith({ content })]));

      expect(row).toContain(`,"${content}",`);
    },
  );

  it("writes negative numbers as numbers", () => {
    const [, row] = csvLines(
      csvOf([
        passageWith({
          features: {
            sentiment_profile: { label: "negative", polarity_score: -0.3 },
          },
        }),
      ]),
    );

    expect(row).toContain(",negative,-0.3,");
  });

  it("guards a term that starts like a formula", () => {
    const [, row] = csvLines(
      csvOf([
        passageWith({
          features: { term_frequency: [{ term: "=cmd", count: 1 }] },
        }),
      ]),
    );

    expect(row).toContain(",'=cmd: 1,");
  });

  it("writes only the header for a run without passages", () => {
    expect(csvLines(csvOf([]))).toHaveLength(1);
  });

  it.each([
    ["term frequency that is not a list", { term_frequency: { vienna: 1 } }],
    ["an empty term frequency entry", { term_frequency: [null] }],
    ["an empty collocation entry", { collocations: [null] }],
    [
      "collocation terms that are not a list",
      { collocations: [{ terms: "old town", count: 1 }] },
    ],
    [
      "a sentiment field that is a list",
      { sentiment_profile: { label: ["good", "great"] } },
    ],
    [
      "a sentiment field that is an object",
      { sentiment_profile: { polarity_score: { value: 1 } } },
    ],
    ["a sentiment profile that is a list", { sentiment_profile: ["positive"] }],
    ["a sentiment profile that is text", { sentiment_profile: "positive" }],
  ])("leaves the cells empty for %s", (_case, features) => {
    const [, row] = csvLines(
      csvOf([passageWith({ features: features as unknown as FeatureMetric })]),
    );

    expect(row).toBe(
      `1,${DATASET_ID},${PASSAGE_OBJECT_ID},,,,,,0.5,Vienna lies on the Danube.,,,,,,,,,`,
    );
  });

  it("keeps the well-formed entries next to malformed ones", () => {
    const [, row] = csvLines(
      csvOf([
        passageWith({
          features: {
            term_frequency: [null, { term: "vienna", count: 2 }],
            collocations: [
              { terms: "x" },
              { terms: ["old", "town"], count: 1, association_score: 5 },
            ],
          } as unknown as FeatureMetric,
        }),
      ]),
    );

    expect(row).toContain(",vienna: 2,");
    expect(row.endsWith(",old town: 1 (5)")).toBe(true);
  });

  it.each([
    ["missing", { count: 4, association_score: 0.5 }],
    ["an empty list of", { terms: [], count: 1, association_score: 2 }],
    ["only blank", { terms: [null, ""], count: 1, association_score: 2 }],
  ])("skips a collocation with %s terms", (_, entry) => {
    const [, row] = csvLines(
      csvOf([
        passageWith({
          features: {
            collocations: [
              entry,
              { terms: ["old", "town"], count: 1, association_score: 5 },
            ],
          } as unknown as FeatureMetric,
        }),
      ]),
    );

    expect(row.endsWith(",old town: 1 (5)")).toBe(true);
  });
});

describe("analysisFileName", () => {
  it.each([
    ["json", new Date(2026, 2, 7, 23, 59), "language-analysis-2026-03-07.json"],
    ["csv", new Date(2026, 2, 7, 23, 59), "language-analysis-2026-03-07.csv"],
    ["json", new Date(2026, 2, 7, 0, 1), "language-analysis-2026-03-07.json"],
  ] as const)(
    "names the %s file after the local export date (%s)",
    (format, exportedAt, name) => {
      expect(analysisFileName(exportedAt, format)).toBe(name);
    },
  );
});
