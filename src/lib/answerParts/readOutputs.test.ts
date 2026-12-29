import { describe, expect, it } from "vitest";
import { readOutputs } from "./readOutputs";

const TEXT = "### Average temperature in Athens, summer 2024\n\nJuly was hot.";
const SQL = "SELECT month, AVG(temp_mean) AS mean_c FROM measurements";
const monthTable = {
  columns: [
    { columnNumber: 0, name: "month" },
    { columnNumber: 1, name: "mean_c" },
  ],
  rows: [
    {
      rowNumber: 0,
      cells: [
        { column: "month", value: "2024-06" },
        { column: "mean_c", value: 27.1 },
      ],
    },
  ],
};
const CANNOT_ANSWER = "The selected datasets hold no rainfall data.";

const markdownOutput = (extra: Record<string, unknown> = {}) => ({
  id: "answer",
  kind: "Markdown",
  role: "Answer",
  sources: [],
  markdown: TEXT,
  ...extra,
});
const tableOutput = (
  table: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) => ({
  id: "table_1",
  kind: "Table",
  role: "Answer",
  sources: [],
  table: { datasetId: "A", sql: SQL, ...monthTable, ...table },
  ...extra,
});
const textOutput = { id: "text_1", kind: "Text", text: "54 *cities*" };
const messageOutput = {
  id: "message_1",
  kind: "Message",
  text: CANNOT_ANSWER,
  reason: "CannotAnswer",
};
const suggestedOutput = {
  id: "suggested",
  kind: "SuggestedDatasets",
  reason: "DatasetSearch",
  datasets: [{ id: "S", name: "Suggested" }],
};
const mapOutput = { id: "map_1", kind: "Map", points: [] };
const unknownOutput = { id: "x", kind: "Unknown", content: SQL };

const read = (
  outputs: unknown,
  extra: Record<string, unknown> = {},
  asked: string[] = [],
) => readOutputs({ status: "Complete", outputs, errors: [], ...extra }, asked);

const markdownPart = { type: "markdown", markdown: TEXT };
const tablePart = { type: "table", table: monthTable, sqlQuery: SQL };

describe("readOutputs: outputs in order", () => {
  it("reads each supported kind", () => {
    expect(
      read([markdownOutput(), tableOutput(), textOutput, messageOutput]),
    ).toMatchObject({
      parts: [
        markdownPart,
        tablePart,
        { type: "text", text: "54 *cities*" },
        { type: "text", text: CANNOT_ANSWER },
      ],
      hasMissingPart: false,
    });
  });

  it("keeps the returned order", () => {
    expect(read([tableOutput(), markdownOutput()]).parts).toEqual([
      tablePart,
      markdownPart,
    ]);
  });

  it("keeps one unsupported note, at the place of the first", () => {
    expect(
      read([
        mapOutput,
        markdownOutput(),
        suggestedOutput,
        unknownOutput,
        { id: "y", kind: "qwzx" },
        { id: "z", text: TEXT },
      ]),
    ).toMatchObject({
      parts: [{ type: "unsupported" }, markdownPart],
      hasMissingPart: false,
    });
  });
});

describe("readOutputs: numbered kinds and statuses", () => {
  it("reads the names next to the numbers", () => {
    expect(
      read(
        [
          markdownOutput({ kind: 1, kindName: "Markdown" }),
          tableOutput({}, { kind: 2, kindName: "Table" }),
        ],
        { status: 0, statusName: "Complete" },
      ),
    ).toMatchObject({
      parts: [markdownPart, tablePart],
      hasMissingPart: false,
    });
    expect(
      read([markdownOutput()], { status: 1, statusName: "Partial" })
        .hasMissingPart,
    ).toBe(true);
  });

  it("does not guess what a kind without a name means", () => {
    expect(read([markdownOutput({ kind: 2 })])).toMatchObject({
      parts: [{ type: "unsupported" }],
      hasMissingPart: false,
    });
  });

  it.each([
    ["a number without a name", { status: 1 }],
    ["zero without a name", { status: 0 }],
    ["a number with a null name", { status: 1, statusName: null }],
    ["an unknown name", { status: "qwzx" }],
    ["blank text", { status: "" }],
    ["something other than text", { status: {} }],
  ])("does not count a status as complete when it is %s", (_, extra) => {
    expect(read([markdownOutput()], extra)).toMatchObject({
      parts: [markdownPart],
      hasMissingPart: true,
      hasFailed: true,
    });
  });
});

describe("readOutputs: table outputs", () => {
  const noTable = { columns: undefined, rows: undefined };
  const emptyTable = { columns: [], rows: [] };

  it("leaves out missing or blank SQL", () => {
    const withoutSql = { type: "table", table: monthTable };

    expect(read([tableOutput({ sql: undefined })]).parts).toEqual([withoutSql]);
    expect(read([tableOutput({ sql: "  " })]).parts).toEqual([withoutSql]);
  });

  it.each([
    [
      "a cell without a value",
      {
        columns: monthTable.columns,
        rows: [{ rowNumber: 0, cells: [{ column: "month" }] }],
      },
    ],
    ["a broken row", { columns: monthTable.columns, rows: [null] }],
    ["columns and no rows", { columns: monthTable.columns, rows: [] }],
    ["names and plain lists", { columns: ["month"], rows: [["2024-06"]] }],
  ])("keeps a table with %s", (_, table) => {
    expect(read([tableOutput(table)])).toMatchObject({
      parts: [{ type: "table", table, sqlQuery: SQL }],
      hasMissingPart: false,
    });
  });

  it("says that a query without columns, rows and SQL found no rows", () => {
    expect(
      read([tableOutput({ ...emptyTable, sql: undefined })]),
    ).toMatchObject({ parts: [{ type: "noRows" }], hasMissingPart: false });
  });

  it.each([
    ["an empty table", emptyTable, false],
    ["no columns and rows", noTable, true],
  ])("keeps the SQL of an output with %s", (_, table, hasMissingPart) => {
    expect(read([tableOutput(table)])).toMatchObject({
      parts: [{ type: "table", table: emptyTable, sqlQuery: SQL }],
      hasMissingPart,
    });
  });
});

describe("readOutputs: failed and partial answers", () => {
  const error = { message: 'column "x" does not exist' };

  it.each([
    ["errors", { errors: [error] }],
    ["status Partial and an error", { status: "Partial", errors: [error] }],
    ["status Partial alone", { status: "Partial" }],
    ["status Failed and no message", { status: "Failed" }],
  ])("shows what it has with %s", (_, extra) => {
    expect(read([tableOutput()], extra)).toMatchObject({
      parts: [tablePart],
      hasMissingPart: true,
    });
  });

  it("shows only the message when nothing could be answered", () => {
    expect(read([messageOutput], { status: "Failed" })).toMatchObject({
      parts: [{ type: "text", text: CANNOT_ANSWER }],
      hasMissingPart: false,
      hasFailed: true,
    });
  });

  it("adds the note to the message when a dataset also failed", () => {
    expect(
      read([messageOutput], { status: "Failed", errors: [error] }),
    ).toMatchObject({
      parts: [{ type: "text", text: CANNOT_ANSWER }],
      hasMissingPart: true,
    });
  });

  it.each([
    ["no status", { status: undefined }],
    ["a null status", { status: null }],
    ["no errors", { errors: undefined }],
    ["null errors", { errors: null }],
  ])("is complete with %s", (_, extra) => {
    expect(read([tableOutput()], extra).hasMissingPart).toBe(false);
  });

  it("has nothing to show with errors only", () => {
    expect(read([], { errors: [error] })).toMatchObject({
      parts: [],
      hasFailed: true,
      sourceIds: [],
    });
  });

  it.each([
    ["blank Markdown", markdownOutput({ markdown: " \n " })],
    ["no Markdown", markdownOutput({ markdown: undefined })],
    ["something other than text", markdownOutput({ markdown: { text: "x" } })],
    ["blank text", { ...textOutput, text: " " }],
    ["a message without text", { ...messageOutput, text: undefined }],
    ["no table", { id: "table_1", kind: "Table" }],
    ["a null table", { kind: "Table", table: null }],
    ["nothing", null],
    ["text instead of an output", "output"],
  ])("counts an output with %s as missing", (_, output) => {
    expect(read([output, tableOutput()])).toMatchObject({
      parts: [tablePart],
      hasMissingPart: true,
    });
  });

  it.each([
    ["no outputs", undefined],
    ["null outputs", null],
    ["an empty list", []],
    ["outputs that are not a list", {}],
  ])("has nothing to show for %s", (_, outputs) => {
    expect(read(outputs).parts).toEqual([]);
  });
});

describe("readOutputs: sources", () => {
  const sourceIds = (outputs: unknown, asked: string[] = ["A", "B"]) =>
    read(outputs, {}, asked).sourceIds;

  it("lists the datasets named by shown outputs once", () => {
    expect(
      sourceIds([
        markdownOutput({ sources: [{ datasetId: "C" }, { datasetId: "A" }] }),
        tableOutput(),
        tableOutput({ datasetId: "D" }),
      ]),
    ).toEqual(["C", "A", "D"]);
  });

  it("lists the dataset of a query without rows", () => {
    expect(
      sourceIds([tableOutput({ columns: [], rows: [], sql: undefined })]),
    ).toEqual(["A"]);
  });

  it.each([
    ["empty sources", [markdownOutput()]],
    ["no sources", [textOutput]],
    ["a table without a dataset", [tableOutput({ datasetId: undefined })]],
    ["a dataset ID that is not text", [tableOutput({ datasetId: 7 })]],
    ["a blank dataset ID", [tableOutput({ datasetId: " " })]],
    [
      "unreadable sources",
      [markdownOutput({ sources: [null, {}, { datasetId: 7 }] })],
    ],
  ])("uses the asked datasets for %s", (_, outputs) => {
    expect(sourceIds(outputs)).toEqual(["A", "B"]);
    expect(sourceIds(outputs, [])).toEqual([]);
  });

  it("leaves out missing and unsupported outputs", () => {
    expect(
      sourceIds([
        markdownOutput({ markdown: " ", sources: [{ datasetId: "D" }] }),
        { ...mapOutput, sources: [{ datasetId: "E" }] },
        markdownOutput({ sources: [{ datasetId: "A" }] }),
      ]),
    ).toEqual(["A"]);
  });

  it.each([
    ["an unsupported kind", suggestedOutput],
    ["a message", messageOutput],
  ])("lists none when only %s is returned", (_, output) => {
    expect(sourceIds([output])).toEqual([]);
  });
});
