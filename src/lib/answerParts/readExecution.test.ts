import { describe, expect, it } from "vitest";
import { readExecution } from "./readExecution";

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

const markdownOutput = (data: unknown = TEXT) => ({
  id: "answer",
  type: "markdown",
  data,
});
const tableOutput = (extra: Record<string, unknown> = {}) => ({
  id: "table_1",
  type: "table",
  data: { datasetId: "A", sql: SQL, ...monthTable, ...extra },
});
const suggestedOutput = {
  id: "suggested",
  type: "suggestedDatasets",
  data: { datasets: [{ id: "S", name: "Suggested", headline: "..." }] },
};
const mapOutput = { id: "map_1", type: "map", data: {} };

const read = (
  outputs: unknown,
  extra: Record<string, unknown> = {},
  asked: string[] = [],
) =>
  readExecution({ status: "complete", outputs, errors: [], ...extra }, asked);

const markdownPart = { type: "markdown", markdown: TEXT };
const tablePart = { type: "table", table: monthTable, sqlQuery: SQL };

describe("readExecution: outputs in order", () => {
  it("reads the example answer of the proposal", () => {
    expect(
      read([markdownOutput(), tableOutput(), suggestedOutput]),
    ).toMatchObject({
      parts: [markdownPart, tablePart, { type: "unsupported" }],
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
        { id: "x", type: "sql", data: SQL },
        { id: "y", data: TEXT },
      ]).parts,
    ).toEqual([{ type: "unsupported" }, markdownPart]);
  });
});

describe("readExecution: table outputs", () => {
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
    ["no table", noTable, true],
    [
      "a file reference",
      { ...noTable, url: "https://example.org/table.csv" },
      true,
    ],
  ])("keeps the SQL of an output with %s", (_, table, hasMissingPart) => {
    expect(read([tableOutput(table)])).toMatchObject({
      parts: [{ type: "table", table: emptyTable, sqlQuery: SQL }],
      hasMissingPart,
    });
  });

  it("counts a table sent as a file reference as missing", () => {
    expect(
      read([
        markdownOutput(),
        tableOutput({
          ...noTable,
          sql: undefined,
          url: "https://example.org/table.csv",
        }),
      ]),
    ).toMatchObject({ parts: [markdownPart], hasMissingPart: true });
  });
});

describe("readExecution: failed and incomplete answers", () => {
  const error = { message: 'column "x" does not exist' };

  it.each([
    ["errors", { errors: [error] }],
    ["status partial and an error", { status: "partial", errors: [error] }],
    ["status failed", { status: "failed" }],
    ["a status that is not text", { status: 1 }],
  ])("shows what it has with %s", (_, extra) => {
    expect(read([tableOutput()], extra)).toMatchObject({
      parts: [tablePart],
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
      hasMissingPart: true,
      sourceIds: [],
    });
  });

  it.each([
    ["blank text", markdownOutput(" \n ")],
    ["no text", { id: "answer", type: "markdown" }],
    ["something other than text", markdownOutput({ text: "x" })],
    ["a table without data", { id: "table_1", type: "table" }],
    ["a table with null data", { type: "table", data: null }],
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

describe("readExecution: sources", () => {
  const sourceIds = (outputs: unknown, asked: string[] = ["A", "B"]) =>
    read(outputs, {}, asked).sourceIds;

  it("lists the datasets named by tables once", () => {
    expect(sourceIds([markdownOutput(), tableOutput()])).toEqual(["A"]);
    expect(
      sourceIds([
        tableOutput(),
        tableOutput({ datasetId: "C" }),
        tableOutput(),
      ]),
    ).toEqual(["A", "C"]);
  });

  it("lists the dataset of a query without rows", () => {
    expect(
      sourceIds([tableOutput({ columns: [], rows: [], sql: undefined })]),
    ).toEqual(["A"]);
  });

  it.each([
    ["only text", [markdownOutput()]],
    ["a table without a dataset", [tableOutput({ datasetId: undefined })]],
    ["a dataset ID that is not text", [tableOutput({ datasetId: 7 })]],
    ["a blank dataset ID", [tableOutput({ datasetId: " " })]],
  ])("uses the asked datasets for %s", (_, outputs) => {
    expect(sourceIds(outputs)).toEqual(["A", "B"]);
    expect(sourceIds(outputs, [])).toEqual([]);
  });

  it("leaves out missing and unsupported outputs", () => {
    expect(
      sourceIds([
        tableOutput({
          datasetId: "D",
          columns: undefined,
          rows: undefined,
          sql: undefined,
        }),
        { type: "map", data: { datasetId: "E" } },
        markdownOutput(),
      ]),
    ).toEqual(["A", "B"]);
  });

  it("lists none when nothing but an unsupported type is returned", () => {
    expect(sourceIds([suggestedOutput])).toEqual([]);
  });
});
