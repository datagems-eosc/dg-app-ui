import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ logWarn: vi.fn() }));

import { logWarn } from "@/lib/logger";
import {
  CAUSE_CORRELATION_ID,
  CORRELATION_ID,
  QUESTION_UNANSWERABLE,
  serviceCause,
  systemErrorBody,
} from "./gatewayError.fixtures";
import { mergeMessages } from "./messageMergeUtils";
import {
  parseConversationMessage,
  parseSearchInDataExploreResponse,
} from "./messageUtils";

/**
 * When the generated SQL fails to run, the Gateway still answers
 * HTTP 200, with `status` 1 (Error, a numeric enum in dg-app-api
 * InDataExplorationBuilder) and a "none" result entry carrying the service's
 * technical message.
 */
const ANSWER_FAILED = "This question can't be answered from the selected data.";

const failedAnswer = (message?: string) => ({
  result: {
    question: "qwzx vbnm plok",
    status: 1,
    entries: [
      {
        status: 1,
        process: { sql: { query: "SELECT * FROM t WHERE x = 'qwzx'" } },
        result: message === undefined ? {} : { message },
      },
    ],
  },
});

describe("parseSearchInDataExploreResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["with the service's message", 'column "x" does not exist'],
    ["without a message", undefined],
  ])(
    "shows the cannot-answer message for a failed SQL run (%s)",
    (_, message) => {
      const parsed = parseSearchInDataExploreResponse(failedAnswer(message), [
        "d-1",
      ]);

      expect(parsed?.content).toBe(ANSWER_FAILED);
      expect(parsed?.parts).toBeUndefined();
      expect(parsed?.content).not.toContain("does not exist");
    },
  );

  it.each([
    ["empty entries", []],
    ["no entries", undefined],
  ])(
    "shows the cannot-answer message for a failed answer with %s",
    (_, entries) => {
      const parsed = parseSearchInDataExploreResponse(
        { result: { status: 1, entries } },
        ["d-1"],
      );

      expect(parsed?.content).toBe(ANSWER_FAILED);
    },
  );

  it("drops the failed SQL and map coordinates", () => {
    const answer = failedAnswer("syntax error");
    const parsed = parseSearchInDataExploreResponse(
      {
        result: {
          ...answer.result,
          data: { InputParams: [{ lat: 38, lon: 23.7 }] },
        },
      },
      ["d-1"],
    );

    expect(parsed?.parts).toBeUndefined();
    expect(parsed?.latitude).toBeUndefined();
    expect(parsed?.longitude).toBeUndefined();
  });

  it("logs that the answer failed, not the service's message", () => {
    // The SQL error can quote values taken from the user's question.
    parseSearchInDataExploreResponse(
      failedAnswer('column "qwzx" does not exist'),
      ["d-1"],
    );

    expect(logWarn).toHaveBeenCalledWith("In-data answer failed");
    expect(JSON.stringify(vi.mocked(logWarn).mock.calls)).not.toContain("qwzx");
  });

  it("accepts the status as text too", () => {
    const answer = failedAnswer();
    const parsed = parseSearchInDataExploreResponse(
      { result: { ...answer.result, status: "Error" } },
      ["d-1"],
    );

    expect(parsed?.content).toBe(ANSWER_FAILED);
  });

  it("shows the cannot-answer message for a stored failed answer", () => {
    const answer = failedAnswer("syntax error").result;
    const stored = {
      id: "m-2",
      kind: 3,
      createdAt: "2026-11-19T10:00:00Z",
      data: {
        kind: 3,
        payload: { ...answer, data: { InputParams: [{ lat: 38, lon: 23.7 }] } },
      },
    } as unknown as Parameters<typeof parseConversationMessage>[0];

    const parsed = parseConversationMessage(stored, 1);

    expect(parsed.content).toBe(ANSWER_FAILED);
    expect(parsed.parts).toBeUndefined();
    expect(parsed.latitude).toBeUndefined();
  });

  it("renders a successful table answer as before", () => {
    const table = {
      columns: [{ columnNumber: 0, name: "rain" }],
      rows: [{ rowNumber: 0, cells: [{ column: "rain", value: 12 }] }],
    };
    const parsed = parseSearchInDataExploreResponse(
      { result: { status: 0, entries: [{ status: 0, result: { table } }] } },
      ["d-1"],
    );

    expect(parsed?.content).toBe("");
    expect(parsed?.parts).toEqual([{ type: "table", table }]);
    expect(logWarn).not.toHaveBeenCalled();
  });
});

const emptyAnswer = {
  question: "What was the average temperature in Athens in July 2020?",
  status: 0,
  data: { InputParams: [{ lat: 38, lon: 23.7 }] },
  entries: [
    {
      status: 0,
      process: { sql: { query: "SELECT avg(t) FROM w" } },
      result: { kind: 0 },
    },
  ],
};

const stored = (payload: unknown) =>
  ({
    id: "m-3",
    kind: 3,
    createdAt: "2026-12-07T10:00:00Z",
    data: { kind: 3, payload },
  }) as unknown as Parameters<typeof parseConversationMessage>[0];

const TABLE = {
  columns: [{ columnNumber: 0, name: "rain" }],
  rows: [{ rowNumber: 0, cells: [{ column: "rain", value: 12 }] }],
};

describe("an answer with no result", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("says that a result of kind 0 found no rows, without SQL, table or map", () => {
    const parsed = parseSearchInDataExploreResponse({ result: emptyAnswer }, [
      "d-1",
    ]);

    expect(parsed).toMatchObject({
      content: "",
      parts: [{ type: "noRows" }],
      hasMissingPart: false,
      relatedDatasetIds: ["d-1"],
    });
    expect(parsed?.latitude).toBeUndefined();
    expect(logWarn).not.toHaveBeenCalled();
  });

  it.each([
    ["empty entries", []],
    ["no entries", undefined],
    ["an entry without a table", [{ status: 0, result: {} }]],
  ])(
    "shows the rephrase message for a successful answer with %s",
    (_, entries) => {
      const parsed = parseSearchInDataExploreResponse(
        { result: { status: 0, entries } },
        ["d-1"],
      );

      expect(parsed?.content).toBe(ANSWER_FAILED);
    },
  );

  it("says that a stored result of kind 0 found no rows", () => {
    const parsed = parseConversationMessage(stored(emptyAnswer), 1);

    expect(parsed).toMatchObject({
      content: "",
      parts: [{ type: "noRows" }],
      hasMissingPart: false,
    });
    expect(parsed.latitude).toBeUndefined();
  });

  it.each([
    ["empty entries", { status: 0, entries: [] }],
    ["no entries", { status: 0 }],
  ])("shows the rephrase message for a stored answer with %s", (_, payload) => {
    expect(parseConversationMessage(stored(payload), 1).content).toBe(
      ANSWER_FAILED,
    );
  });

  it("still renders a stored table answer", () => {
    const parsed = parseConversationMessage(
      stored({
        status: 0,
        entries: [{ status: 0, result: { kind: 1, table: TABLE } }],
      }),
      1,
    );

    expect(parsed.content).toBe("");
    expect(parsed.parts).toEqual([{ type: "table", table: TABLE }]);
  });
});

const MARKDOWN = "The warmest month was **July**.";
const markdownEntry = {
  status: 0,
  result: {
    kind: 2,
    kindName: "Markdown",
    markdown: MARKDOWN,
    sources: [{ datasetId: "A", name: "Athens weather stations" }],
  },
};
const tableEntry = {
  status: 0,
  process: { sql: { query: "SELECT rain FROM weather" } },
  result: { kind: 1, table: TABLE },
};
const failedEntry = {
  status: 1,
  result: { kind: 0, message: 'column "qwzx" does not exist' },
};
const COORDINATES = { InputParams: [{ lat: 38, lon: 23.7 }] };

const arrives = (payload: unknown) =>
  parseSearchInDataExploreResponse({ result: payload }, ["asked"]);
const reopens = (payload: unknown) =>
  parseConversationMessage(stored(payload), 1);

describe("an answer in parts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["when it arrives", arrives],
    ["when it is reopened", reopens],
  ])("gives every part in order and one missing part, %s", (_, open) => {
    const message = open({
      status: 0,
      entries: [markdownEntry, failedEntry, tableEntry],
    });

    expect(message).toMatchObject({
      content: "",
      parts: [
        { type: "markdown", markdown: MARKDOWN },
        { type: "table", table: TABLE, sqlQuery: "SELECT rain FROM weather" },
      ],
      hasMissingPart: true,
    });
  });

  it.each([
    ["when it arrives", arrives],
    ["when it is reopened", reopens],
  ])("lists the returned sources, %s", (_, open) => {
    expect(open({ status: 0, entries: [markdownEntry] })).toMatchObject({
      sources: 1,
      relatedDatasetIds: ["A"],
    });
  });

  it("uses the asked datasets only for a new answer without sources", () => {
    const payload = { status: 0, entries: [tableEntry] };

    expect(arrives(payload)?.relatedDatasetIds).toEqual(["asked"]);
    expect(reopens(payload)).toMatchObject({
      sources: 0,
      relatedDatasetIds: [],
    });
  });

  it.each([
    ["when it arrives", arrives],
    ["when it is reopened", reopens],
  ])("keeps coordinates only with a table, %s", (_, open) => {
    const answer = (entry: unknown) =>
      open({ status: 0, data: COORDINATES, entries: [entry] });

    expect(answer(tableEntry)).toMatchObject({ latitude: 38, longitude: 23.7 });
    expect(answer(markdownEntry)?.latitude).toBeUndefined();
    expect(answer(markdownEntry)?.longitude).toBeUndefined();
  });

  it("logs the kinds of a partly shown new answer and nothing else", () => {
    arrives({
      status: 0,
      entries: [
        markdownEntry,
        failedEntry,
        { status: 0, result: { kind: 5, kindName: "qwzx" } },
      ],
    });

    expect(vi.mocked(logWarn).mock.calls).toEqual([
      ["In-data answer shown in part", { kinds: [2, 0, 5] }],
    ]);
  });

  it("logs an unsupported kind on its own", () => {
    arrives({ status: 0, entries: [{ status: 0, result: { kind: 5 } }] });

    expect(logWarn).toHaveBeenCalledWith("In-data answer shown in part", {
      kinds: [5],
    });
  });

  it("logs nothing for a complete or a reopened answer", () => {
    arrives({ status: 0, entries: [markdownEntry, tableEntry] });
    reopens({ status: 0, entries: [markdownEntry, failedEntry] });
    reopens({ status: 1, entries: [failedEntry] });

    expect(logWarn).not.toHaveBeenCalled();
  });

  it("logs no result when every entry failed in an answer marked successful", () => {
    expect(arrives({ status: 0, entries: [failedEntry] })?.content).toBe(
      ANSWER_FAILED,
    );
    expect(logWarn).toHaveBeenCalledWith("In-data answer had no result");
  });
});

describe("a new answer and its saved copy", () => {
  it("become one message", () => {
    const payload = { status: 0, entries: [markdownEntry, failedEntry] };
    const added = arrives(payload);
    const saved = parseConversationMessage(
      { ...stored(payload), createdAt: new Date().toISOString() },
      1,
    );

    expect(added && mergeMessages([saved], [added])).toEqual([saved]);
  });
});

const markdownOutput = { id: "answer", type: "markdown", data: MARKDOWN };
const tableOutput = {
  id: "table_1",
  type: "table",
  data: { datasetId: "A", sql: "SELECT rain FROM weather", ...TABLE },
};
const execution = (outputs: unknown, extra: Record<string, unknown> = {}) => ({
  conversationId: "c-1",
  execution: { status: "complete", outputs, errors: [], ...extra },
});

const arrivesTyped = (response: unknown) =>
  parseSearchInDataExploreResponse(response, ["asked"]);

describe("an answer made of typed outputs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["when it arrives", arrivesTyped],
    ["when it arrives under result", arrives],
    ["when it is reopened", reopens],
  ])("gives its parts, note and sources, %s", (_, open) => {
    expect(
      open(
        execution([markdownOutput, tableOutput], {
          status: "partial",
          errors: [{ message: "qwzx" }],
        }),
      ),
    ).toMatchObject({
      content: "",
      parts: [
        { type: "markdown", markdown: MARKDOWN },
        { type: "table", table: TABLE, sqlQuery: "SELECT rain FROM weather" },
      ],
      hasMissingPart: true,
      sources: 1,
      relatedDatasetIds: ["A"],
    });
  });

  it("shows the same table part as a table entry", () => {
    expect(arrivesTyped(execution([tableOutput]))?.parts).toEqual(
      arrives({ status: 0, entries: [tableEntry] })?.parts,
    );
  });

  it("uses the asked datasets only for a new answer that names none", () => {
    const response = execution([markdownOutput]);

    expect(arrivesTyped(response)?.relatedDatasetIds).toEqual(["asked"]);
    expect(reopens(response).relatedDatasetIds).toEqual([]);
  });

  it.each([
    ["when it arrives", arrivesTyped],
    ["when it is reopened", reopens],
  ])("shows the cannot-answer message for errors only, %s", (_, open) => {
    const message = open({
      execution: { status: "failed", errors: [{ message: "qwzx" }] },
    });

    expect(message?.content).toBe(ANSWER_FAILED);
    expect(message?.parts).toBeUndefined();
    expect(JSON.stringify(message)).not.toContain("qwzx");
  });

  describe.each([
    ["when it arrives", arrivesTyped],
    ["when it is reopened", reopens],
  ])("with errors in the common format, %s", (_, open) => {
    const userError = {
      text: QUESTION_UNANSWERABLE,
      chain: [
        { message: QUESTION_UNANSWERABLE, correlationId: CAUSE_CORRELATION_ID },
      ],
    };

    it("keeps the service's message for users of a failed answer", () => {
      expect(open(execution([], { errors: [serviceCause()] }))).toMatchObject({
        content: ANSWER_FAILED,
        error: userError,
      });
    });

    it("keeps the service's message for users next to what worked", () => {
      const message = open(
        execution([markdownOutput], {
          status: "partial",
          errors: [serviceCause()],
        }),
      );

      expect(message).toMatchObject({ hasMissingPart: true, error: userError });
      expect(message?.parts).toHaveLength(1);
    });

    it.each([
      ["a failed answer", [], ANSWER_FAILED],
      [
        "a partial answer",
        [markdownOutput],
        "Part of this answer couldn't be loaded.",
      ],
    ])("offers the reference of a system error for %s", (_, outputs, text) => {
      const message = open(execution(outputs, { errors: [systemErrorBody()] }));

      expect(message?.error).toEqual({ text, reference: CORRELATION_ID });
      expect(JSON.stringify(message)).not.toContain(systemErrorBody().message);
    });

    it("has no error when there is none", () => {
      expect(open(execution([markdownOutput]))).not.toHaveProperty("error");
    });
  });

  it.each([
    ["null", null],
    ["without outputs and errors", { status: "complete" }],
    ["empty", { status: "complete", outputs: [], errors: [] }],
  ])("reads the entries next to an execution that is %s", (_, value) => {
    const result = { status: 0, entries: [tableEntry] };
    const tableParts = [{ type: "table" }];

    expect(arrives({ ...result, execution: value })?.parts).toMatchObject(
      tableParts,
    );
    expect(arrivesTyped({ execution: value, result })?.parts).toMatchObject(
      tableParts,
    );
    expect(reopens({ ...result, execution: value }).parts).toMatchObject(
      tableParts,
    );
  });

  it("prefers outputs to the entries next to them", () => {
    const { execution: value } = execution([markdownOutput]);
    const result = { status: 0, entries: [tableEntry] };
    const markdownParts = [{ type: "markdown", markdown: MARKDOWN }];

    expect(arrivesTyped({ execution: value, result })?.parts).toEqual(
      markdownParts,
    );
    expect(reopens({ ...result, execution: value }).parts).toEqual(
      markdownParts,
    );
  });

  it("reads the filled execution when the response and its result hold one", () => {
    const filled = execution([markdownOutput]);
    const empty = execution([]);
    const markdownParts = [{ type: "markdown", markdown: MARKDOWN }];

    expect(arrivesTyped({ ...filled, result: empty })?.parts).toEqual(
      markdownParts,
    );
    expect(arrivesTyped({ ...empty, result: filled })?.parts).toEqual(
      markdownParts,
    );
  });

  it.each([
    ["when it arrives", arrivesTyped],
    ["when it is reopened", reopens],
  ])("shows the cannot-answer message for a status alone, %s", (_, open) => {
    expect(open({ execution: { status: "failed" } })?.content).toBe(
      ANSWER_FAILED,
    );
  });

  it("logs the known types of a partly shown new answer and nothing else", () => {
    arrivesTyped(
      execution(
        [
          markdownOutput,
          tableOutput,
          { type: "map", data: {} },
          { type: "suggestedDatasets", data: {} },
          { type: "qwzx", data: "qwzx" },
          { data: "qwzx" },
          null,
        ],
        { errors: [{ message: "qwzx" }] },
      ),
    );

    expect(vi.mocked(logWarn).mock.calls).toEqual([
      [
        "In-data answer shown in part",
        {
          types: [
            "markdown",
            "table",
            "map",
            "suggestedDatasets",
            "other",
            "other",
            "other",
          ],
        },
      ],
    ]);
  });

  it.each([
    ["errors only", execution([], { errors: [{ message: "qwzx" }] })],
    ["a failed status", execution([], { status: "failed" })],
    [
      "a failed status next to empty entries",
      {
        ...execution([], { status: "failed" }),
        result: { status: 0, entries: [] },
      },
    ],
  ])("logs that an answer with %s failed", (_, response) => {
    arrivesTyped(response);

    expect(vi.mocked(logWarn).mock.calls).toEqual([["In-data answer failed"]]);
  });

  it.each([
    ["failed", [], "In-data answer failed", {}],
    [
      "partial",
      [markdownOutput],
      "In-data answer shown in part",
      { types: ["markdown"] },
    ],
  ])(
    "logs the reference of a %s answer without its text",
    (_, outputs, text, details) => {
      arrivesTyped(execution(outputs, { errors: [serviceCause()] }));

      expect(vi.mocked(logWarn).mock.calls).toEqual([
        [
          text,
          {
            ...details,
            error: expect.objectContaining({
              correlationId: CAUSE_CORRELATION_ID,
            }),
          },
        ],
      ]);
      expect(JSON.stringify(vi.mocked(logWarn).mock.calls)).not.toContain(
        QUESTION_UNANSWERABLE,
      );
    },
  );

  it("logs that a complete answer without outputs had no result", () => {
    arrivesTyped(execution([]));

    expect(vi.mocked(logWarn).mock.calls).toEqual([
      ["In-data answer had no result"],
    ]);
  });

  it("logs nothing for a complete or a reopened answer", () => {
    arrivesTyped(execution([markdownOutput, tableOutput]));
    reopens(execution([markdownOutput], { status: "partial" }));

    expect(logWarn).not.toHaveBeenCalled();
  });

  it("becomes one message with its saved copy", () => {
    const response = execution([markdownOutput]);
    const added = arrivesTyped(response);
    const saved = parseConversationMessage(
      { ...stored(response), createdAt: new Date().toISOString() },
      1,
    );

    expect(added && mergeMessages([saved], [added])).toEqual([saved]);
  });
});
