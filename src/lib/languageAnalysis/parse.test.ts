import { describe, expect, it } from "vitest";
import {
  analysisPayload,
  CONVERSATION_ID,
  DATASET_ID,
  ENTRY_ID,
  envelopedAllFieldsOmitted,
  envelopedEmpty,
  envelopedNullFields,
  envelopedWithData,
  envelopedWithoutConversationId,
  PASSAGE_OBJECT_ID,
  passagesWithoutFeatures,
  unrecognizedEnvelope,
  wrongTypeResults,
} from "./fixtures";
import { parseLinguisticFeatures } from "./parse";

const okResult = (raw: unknown) => {
  const outcome = parseLinguisticFeatures(raw);
  if (outcome.kind !== "ok") throw new Error("expected ok");
  return outcome.result;
};

describe("parseLinguisticFeatures", () => {
  it("reports the response with rag_output, features and used_chunks as unrecognized", () => {
    const outcome = parseLinguisticFeatures({
      result: {
        rag_output: { query_time: 1.2, results: [{ content: "Vienna" }] },
        features: [{ object_id: "chunk-1", term_frequency: [] }],
        used_chunks: [],
      },
      conversationId: CONVERSATION_ID,
    });

    expect(outcome).toEqual({
      kind: "unrecognized",
      diagnostic: {
        keys: ["conversationId", "result"],
        unknownKeyCount: 3,
        valueType: "object",
      },
    });
  });

  it("reports results outside the result envelope as unrecognized", () => {
    const outcome = parseLinguisticFeatures({
      query_time: 0.9,
      results: [{ content: "Vienna" }],
    });

    expect(outcome.kind).toBe("unrecognized");
  });

  it("keeps conversationId and query_time from the envelope", () => {
    const result = okResult(envelopedWithData);

    expect(result.conversationId).toBe(CONVERSATION_ID);
    expect(result.queryTime).toBe(0.9);
    expect(result.passages).toHaveLength(2);
  });

  it("reads the dev envelope that omits a null conversationId", () => {
    const result = okResult(envelopedWithoutConversationId);

    expect(result.conversationId).toBeNull();
    expect(result.passages).toHaveLength(2);
  });

  it("normalises a passage with its source details and the features it arrived with", () => {
    const [first, second] = okResult(envelopedWithData).passages;

    expect(first).toEqual({
      content: "Vienna lies on the Danube.",
      datasetId: DATASET_ID,
      objectId: PASSAGE_OBJECT_ID,
      similarity: 0.71,
      entryId: ENTRY_ID,
      title: "Danube",
      year: "1911",
      language: "en",
      fileName: "danube.xml",
      features: {
        dataset_id: DATASET_ID,
        object_id: PASSAGE_OBJECT_ID,
        similarity: 0.71,
        term_frequency: analysisPayload.results[0].term_frequency,
        sentiment_profile: analysisPayload.results[0].sentiment_profile,
        collocations: analysisPayload.results[0].collocations,
      },
    });
    expect(second.features?.collocations).toEqual(
      analysisPayload.results[1].collocations,
    );
  });

  it("derives the features list from the passages", () => {
    const result = okResult(envelopedWithData);

    expect(result.features).toEqual(result.passages.map((p) => p.features));
  });

  it("keeps only the features a passage carries when the others were not requested", () => {
    const { sentiment_profile } = analysisPayload.results[0];
    const [passage] = okResult({
      result: { results: [{ content: "Vienna", sentiment_profile }] },
    }).passages;

    expect(passage.features).toEqual({ sentiment_profile });
  });

  it("keeps passages without feature fields and derives no features", () => {
    const result = okResult(passagesWithoutFeatures);

    expect(result.passages.map((p) => p.features)).toEqual([null, null]);
    expect(result.features).toEqual([]);
  });

  it.each([
    ["an empty results list", envelopedEmpty],
    ["null fields", envelopedNullFields],
    ["an envelope whose fields were all omitted", envelopedAllFieldsOmitted],
  ])("treats %s as an empty analysis", (_, raw) => {
    const result = okResult(raw);

    expect(result.passages).toEqual([]);
    expect(result.features).toEqual([]);
  });

  describe("passage metadata", () => {
    const passageWith = (metadata: unknown) =>
      okResult({ result: { results: [{ content: "Vienna", metadata }] } })
        .passages[0];

    it.each([
      ["missing", undefined],
      ["null", null],
      ["a string", "Danube"],
      ["a list", ["Danube"]],
    ])("drops source details when metadata is %s", (_, metadata) => {
      expect(passageWith(metadata)).toEqual({
        content: "Vienna",
        features: null,
      });
    });

    it("drops a title that is an object and keeps a numeric year as text", () => {
      const passage = passageWith({
        id: 42,
        title: { de: "Donau" },
        year: 1911,
        language: null,
        file_name: Number.NaN,
      });

      expect(passage).toEqual({
        content: "Vienna",
        entryId: "42",
        year: "1911",
        features: null,
      });
    });

    it("falls back to original_filename when file_name is missing", () => {
      expect(
        passageWith({ original_filename: "danube-original.xml" }).fileName,
      ).toBe("danube-original.xml");
      expect(
        passageWith({ file_name: "danube.xml", original_filename: "x.xml" })
          .fileName,
      ).toBe("danube.xml");
    });
  });

  it.each([
    ["a different envelope", unrecognizedEnvelope, [], 2],
    [
      "an envelope around a different payload",
      { result: { Vienna: 3, items: [] }, conversationId: null },
      ["conversationId", "result"],
      2,
    ],
    [
      "results that are a string",
      wrongTypeResults,
      ["conversationId", "result", "result.query_time", "result.results"],
      0,
    ],
    [
      "results that are an object",
      { result: { results: { content: "Vienna" } } },
      ["result", "result.results"],
      0,
    ],
    [
      "results that are not objects",
      { result: { results: [["Vienna"]], Vienna: 1 } },
      ["result", "result.results"],
      1,
    ],
    [
      "a null result",
      { result: null, conversationId: null },
      ["conversationId", "result"],
      0,
    ],
    ["a string", "Vienna lies on the Danube.", [], 0],
    ["null", null, [], 0],
    ["an array", [{ content: "Vienna" }], [], 0],
  ])(
    "reports %s as unrecognized with schema keys only",
    (_, raw, keys, unknownKeyCount) => {
      const outcome = parseLinguisticFeatures(raw);

      expect(outcome.kind).toBe("unrecognized");
      if (outcome.kind !== "unrecognized") return;
      expect(outcome.diagnostic.keys).toEqual(keys);
      expect(outcome.diagnostic.unknownKeyCount).toBe(unknownKeyCount);
      expect(JSON.stringify(outcome.diagnostic)).not.toMatch(/Vienna/);
    },
  );
});
