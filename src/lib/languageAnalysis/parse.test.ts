import { describe, expect, it } from "vitest";
import {
  analysisPayload,
  bareWithData,
  CONVERSATION_ID,
  DATASET_ID,
  ENTRY_ID,
  envelopedAllFieldsOmitted,
  envelopedEmpty,
  envelopedNullFields,
  envelopedWithData,
  envelopedWithoutConversationId,
  joinedEnveloped,
  joinedPayload,
  joinedWithoutFeatures,
  PASSAGE_OBJECT_ID,
  passagesWithoutFeatures,
  unrecognizedEnvelope,
  wrongTypeFeatures,
} from "./fixtures";
import { parseLinguisticFeatures } from "./parse";

describe("parseLinguisticFeatures", () => {
  it("unwraps the Gateway envelope and keeps conversationId", () => {
    const outcome = parseLinguisticFeatures(envelopedWithData);

    expect(outcome.kind).toBe("ok");
    if (outcome.kind !== "ok") return;
    expect(outcome.result.conversationId).toBe(CONVERSATION_ID);
    expect(outcome.result.features).toHaveLength(2);
    expect(outcome.result.passages).toHaveLength(2);
  });

  it("reads the dev envelope that omits a null conversationId", () => {
    const outcome = parseLinguisticFeatures(envelopedWithoutConversationId);

    if (outcome.kind !== "ok") throw new Error("expected ok");
    expect(outcome.result.conversationId).toBeNull();
    expect(outcome.result.features).toHaveLength(2);
  });

  it("normalises passages with their source details from metadata", () => {
    const outcome = parseLinguisticFeatures(envelopedWithData);

    if (outcome.kind !== "ok") throw new Error("expected ok");
    expect(outcome.result.passages[0]).toEqual({
      content: "Vienna lies on the Danube.",
      datasetId: DATASET_ID,
      objectId: PASSAGE_OBJECT_ID,
      similarity: 0.71,
      entryId: ENTRY_ID,
      title: "Danube",
      year: "1911",
      language: "en",
      fileName: "danube.xml",
      features: null,
    });
  });

  it("leaves a passage's features empty and keeps the response features list in the current shape", () => {
    const outcome = parseLinguisticFeatures(envelopedWithData);

    if (outcome.kind !== "ok") throw new Error("expected ok");
    expect(outcome.result.passages.map((p) => p.features)).toEqual([
      null,
      null,
    ]);
    expect(outcome.result.features).toEqual(analysisPayload.features);
    expect(outcome.result.queryTime).toBeNull();
  });

  describe("joined results shape", () => {
    it("reads passages from results, each with the features it arrived with", () => {
      const outcome = parseLinguisticFeatures(joinedEnveloped);

      if (outcome.kind !== "ok") throw new Error("expected ok");
      const [first, second] = outcome.result.passages;
      expect(first).toMatchObject({
        content: "Vienna lies on the Danube.",
        datasetId: DATASET_ID,
        objectId: PASSAGE_OBJECT_ID,
        entryId: ENTRY_ID,
        title: "Danube",
      });
      expect(first.features).toEqual({
        dataset_id: DATASET_ID,
        object_id: PASSAGE_OBJECT_ID,
        similarity: 0.71,
        term_frequency: joinedPayload.results[0].term_frequency,
        sentiment_profile: joinedPayload.results[0].sentiment_profile,
        collocations: joinedPayload.results[0].collocations,
      });
      expect(second.features?.collocations).toEqual(
        joinedPayload.results[1].collocations,
      );
    });

    it("derives the top-level features from the passages and keeps query_time", () => {
      const outcome = parseLinguisticFeatures(joinedEnveloped);

      if (outcome.kind !== "ok") throw new Error("expected ok");
      expect(outcome.result.features).toEqual(
        outcome.result.passages.map((p) => p.features),
      );
      expect(outcome.result.queryTime).toBe(0.9);
      expect(outcome.result.conversationId).toBe(CONVERSATION_ID);
    });

    it("reads the bare joined payload like the enveloped one", () => {
      const enveloped = parseLinguisticFeatures(joinedEnveloped);
      const bare = parseLinguisticFeatures(joinedPayload);

      if (enveloped.kind !== "ok" || bare.kind !== "ok") {
        throw new Error("expected ok");
      }
      expect(bare.result.passages).toEqual(enveloped.result.passages);
      expect(bare.result.features).toEqual(enveloped.result.features);
      expect(bare.result.conversationId).toBeNull();
    });

    it("keeps passages without feature fields and derives no features", () => {
      const outcome = parseLinguisticFeatures(joinedWithoutFeatures);

      if (outcome.kind !== "ok") throw new Error("expected ok");
      expect(outcome.result.passages).toHaveLength(2);
      expect(outcome.result.passages.map((p) => p.features)).toEqual([
        null,
        null,
      ]);
      expect(outcome.result.features).toEqual([]);
    });

    it("takes passages and features from results only when the payload also carries rag_output and features", () => {
      const outcome = parseLinguisticFeatures({
        result: {
          ...analysisPayload,
          ...joinedPayload,
          results: [joinedPayload.results[1]],
        },
      });

      if (outcome.kind !== "ok") throw new Error("expected ok");
      expect(outcome.result.passages.map((p) => p.content)).toEqual([
        "The old town of Vienna is a heritage site.",
      ]);
      expect(outcome.result.features).toHaveLength(1);
      expect(outcome.result.features[0].collocations).toEqual(
        joinedPayload.results[1].collocations,
      );
    });

    it("treats an empty results list as an empty analysis, even next to rag_output", () => {
      const outcome = parseLinguisticFeatures({
        result: { ...analysisPayload, query_time: 0.2, results: [] },
      });

      if (outcome.kind !== "ok") throw new Error("expected ok");
      expect(outcome.result.passages).toEqual([]);
      expect(outcome.result.features).toEqual([]);
    });

    it("reads the current fields when results is null", () => {
      const outcome = parseLinguisticFeatures({
        result: { ...analysisPayload, results: null },
      });

      if (outcome.kind !== "ok") throw new Error("expected ok");
      expect(outcome.result.passages).toHaveLength(2);
      expect(outcome.result.features).toEqual(analysisPayload.features);
    });

    it("treats a results-only null payload as empty", () => {
      const outcome = parseLinguisticFeatures({ result: { results: null } });

      if (outcome.kind !== "ok") throw new Error("expected ok");
      expect(outcome.result.passages).toEqual([]);
      expect(outcome.result.features).toEqual([]);
    });

    it.each([
      ["a string", "Vienna lies on the Danube."],
      ["an object", { content: "Vienna" }],
      ["a list of strings", ["Vienna"]],
    ])("reports results that are %s as unrecognized", (_, results) => {
      expect(parseLinguisticFeatures({ result: { results } }).kind).toBe(
        "unrecognized",
      );
    });
  });

  describe("passage metadata", () => {
    const passageWith = (metadata: unknown) => {
      const outcome = parseLinguisticFeatures({
        result: { results: [{ content: "Vienna", metadata }] },
      });
      if (outcome.kind !== "ok") throw new Error("expected ok");
      return outcome.result.passages[0];
    };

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

  it("reads the bare payload the same way as the enveloped one", () => {
    const enveloped = parseLinguisticFeatures(envelopedWithData);
    const bare = parseLinguisticFeatures(bareWithData);

    if (enveloped.kind !== "ok" || bare.kind !== "ok") {
      throw new Error("expected ok");
    }
    expect(bare.result.features).toEqual(enveloped.result.features);
    expect(bare.result.passages).toEqual(enveloped.result.passages);
    expect(bare.result.conversationId).toBeNull();
  });

  it.each([
    ["an enveloped empty result", envelopedEmpty, 0],
    ["null fields from the Gateway", envelopedNullFields, 0],
    ["a bare payload with only rag_output", { rag_output: null }, 0],
    ["an envelope whose fields were all omitted", envelopedAllFieldsOmitted, 0],
    ["passages without features", passagesWithoutFeatures, 2],
    ["a bare payload whose fields were all omitted", {}, 0],
    ["a bare payload with only used_chunks", { used_chunks: [] }, 0],
  ])("treats %s as recognized", (_, raw, passageCount) => {
    const outcome = parseLinguisticFeatures(raw);

    expect(outcome.kind).toBe("ok");
    if (outcome.kind !== "ok") return;
    expect(outcome.result.features).toEqual([]);
    expect(outcome.result.passages).toHaveLength(passageCount);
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
      "features of the wrong type",
      wrongTypeFeatures,
      ["conversationId", "result", "result.features", "result.rag_output"],
      0,
    ],
    [
      "features entries that are not objects",
      { result: { features: ["Vienna"], rag_output: null } },
      ["result", "result.features", "result.rag_output"],
      0,
    ],
    [
      "rag_output.results of the wrong type",
      { result: { features: [], rag_output: { results: "Vienna" } } },
      ["result", "result.features", "result.rag_output"],
      0,
    ],
    [
      "passages that are not objects",
      { result: { rag_output: { results: ["Vienna"] } } },
      ["result", "result.rag_output"],
      0,
    ],
    [
      "a null result",
      { result: null, conversationId: null },
      ["conversationId", "result"],
      0,
    ],
    [
      "joined results of the wrong type",
      {
        result: { query_time: 0.4, results: "Vienna", Vienna: 1 },
        conversationId: null,
      },
      ["conversationId", "result", "result.query_time", "result.results"],
      1,
    ],
    [
      "bare joined results of the wrong type",
      { query_time: 0.4, results: [["Vienna"]] },
      ["query_time", "results"],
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
