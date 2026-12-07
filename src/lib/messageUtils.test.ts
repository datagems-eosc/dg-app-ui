import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ logWarn: vi.fn() }));

import { logWarn } from "@/lib/logger";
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
const REPHRASE =
  "This question can't be answered from the selected data. Try rephrasing it.";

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
  ])("shows the rephrase message for a failed SQL run (%s)", (_, message) => {
    const parsed = parseSearchInDataExploreResponse(failedAnswer(message), [
      "d-1",
    ]);

    expect(parsed?.content).toBe(REPHRASE);
    expect(parsed?.tableData).toBeUndefined();
    expect(parsed?.content).not.toContain("does not exist");
  });

  it.each([
    ["empty entries", []],
    ["no entries", undefined],
  ])("shows the rephrase message for a failed answer with %s", (_, entries) => {
    const parsed = parseSearchInDataExploreResponse(
      { result: { status: 1, entries } },
      ["d-1"],
    );

    expect(parsed?.content).toBe(REPHRASE);
  });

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

    expect(parsed?.sqlQuery).toBeUndefined();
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

    expect(parsed?.content).toBe(REPHRASE);
  });

  it("shows the rephrase message for a stored failed answer", () => {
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

    expect(parsed.content).toBe(REPHRASE);
    expect(parsed.tableData).toBeUndefined();
    expect(parsed.sqlQuery).toBeUndefined();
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

    expect(parsed?.content).toBe("Table Results:\n");
    expect(parsed?.tableData).toEqual(table);
    expect(logWarn).not.toHaveBeenCalled();
  });
});

/**
 * A successful run with nothing to show: HTTP 200, `status` 0 and a result of
 * kind 0 (`InDataExploreResultKind.None`), no table and no message.
 */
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

  it("shows the rephrase message for a result of kind 0, without SQL, table or map", () => {
    const parsed = parseSearchInDataExploreResponse({ result: emptyAnswer }, [
      "d-1",
    ]);

    expect(parsed?.content).toBe(REPHRASE);
    expect(parsed?.tableData).toBeUndefined();
    expect(parsed?.sqlQuery).toBeUndefined();
    expect(parsed?.latitude).toBeUndefined();
    expect(parsed?.relatedDatasetIds).toEqual(["d-1"]);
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

      expect(parsed?.content).toBe(REPHRASE);
    },
  );

  it("shows the rephrase message for a stored result of kind 0", () => {
    const parsed = parseConversationMessage(stored(emptyAnswer), 1);

    expect(parsed.content).toBe(REPHRASE);
    expect(parsed.tableData).toBeUndefined();
    expect(parsed.sqlQuery).toBeUndefined();
    expect(parsed.latitude).toBeUndefined();
  });

  it.each([
    ["empty entries", { status: 0, entries: [] }],
    ["no entries", { status: 0 }],
  ])("shows the rephrase message for a stored answer with %s", (_, payload) => {
    expect(parseConversationMessage(stored(payload), 1).content).toBe(REPHRASE);
  });

  it("still renders a stored table answer", () => {
    const parsed = parseConversationMessage(
      stored({
        status: 0,
        entries: [{ status: 0, result: { kind: 1, table: TABLE } }],
      }),
      1,
    );

    expect(parsed.content).toBe("Table Results:\n");
    expect(parsed.tableData).toEqual(TABLE);
  });
});
