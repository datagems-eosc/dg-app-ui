import { describe, expect, it } from "vitest";
import { readAnswer } from "./readAnswer";

const SQL = "SELECT rain FROM weather";
const rainTable = {
  columns: [{ columnNumber: 0, name: "rain" }],
  rows: [{ rowNumber: 0, cells: [{ column: "rain", value: 12 }] }],
};

const tableEntry = (extra: Record<string, unknown> = {}) => ({
  status: 0,
  result: { kind: 1, table: rainTable },
  ...extra,
});

const read = (entries: unknown, status: unknown = 0, asked: string[] = []) =>
  readAnswer({ status, entries }, asked);

describe("readAnswer: one table", () => {
  it("reads a table entry as a table part", () => {
    expect(read([tableEntry()])).toMatchObject({
      parts: [{ type: "table", table: rainTable }],
      hasMissingPart: false,
    });
  });

  it.each([
    ["query", { query: `  ${SQL} ` }],
    ["pattern, without a query", { pattern: SQL }],
  ])("reads the SQL from its %s", (_, sql) => {
    expect(read([tableEntry({ process: { sql } })]).parts).toEqual([
      { type: "table", table: rainTable, sqlQuery: SQL },
    ]);
  });

  it("leaves out blank SQL", () => {
    expect(
      read([tableEntry({ process: { sql: { query: "  " } } })]).parts,
    ).toEqual([{ type: "table", table: rainTable }]);
  });

  it("reads a saved table without a kind or an entry status", () => {
    expect(
      readAnswer({ entries: [{ result: { table: rainTable } }] }, []).parts,
    ).toEqual([{ type: "table", table: rainTable }]);
  });
});

describe("readAnswer: entries as the Gateway returned them in December 2026", () => {
  const sql = { reasoning: "validator", query: SQL };

  it("reads a table whose cell has no value", () => {
    const table = {
      columns: [{ columnNumber: 0, name: "avg_tmean_celsius" }],
      rows: [{ rowNumber: 0, cells: [{ column: "avg_tmean_celsius" }] }],
    };

    expect(
      read([
        {
          status: 0,
          statusName: "Success",
          process: { kind: 1, kindName: "Sql", sql },
          result: { kind: 1, kindName: "Table", table },
        },
      ]),
    ).toMatchObject({
      parts: [{ type: "table", table, sqlQuery: SQL }],
      hasMissingPart: false,
    });
  });

  it("reads a query that found nothing, with its SQL kept in the entry", () => {
    expect(
      read([
        {
          status: 0,
          statusName: "Success",
          process: { kind: 1, kindName: "Sql", sql },
          result: { kind: 0, kindName: "None" },
        },
      ]),
    ).toMatchObject({ parts: [{ type: "noRows" }], hasMissingPart: false });
  });

  it("reads a failure without SQL or a message", () => {
    expect(
      read(
        [
          {
            status: 1,
            process: { kind: 0, kindName: "None" },
            result: { kind: 0, kindName: "None" },
          },
        ],
        1,
      ),
    ).toMatchObject({ parts: [], hasMissingPart: true });
  });
});

const TEXT = "### Summer 2024\n\nThe warmest month was **July**.";

const markdownEntry = (extra: Record<string, unknown> = {}) => ({
  status: 0,
  statusName: "Success",
  process: { kind: 0, kindName: "None" },
  result: { kind: 2, kindName: "Markdown", markdown: TEXT, ...extra },
});

describe("readAnswer: several entries", () => {
  it("keeps the returned order", () => {
    const table = { type: "table", table: rainTable };
    const markdown = { type: "markdown", markdown: TEXT };

    expect(read([markdownEntry(), tableEntry()]).parts).toEqual([
      markdown,
      table,
    ]);
    expect(read([tableEntry(), markdownEntry()]).parts).toEqual([
      table,
      markdown,
    ]);
  });

  it("gives each table its own SQL", () => {
    expect(
      read([tableEntry({ process: { sql: { query: SQL } } }), tableEntry()])
        .parts,
    ).toEqual([
      { type: "table", table: rainTable, sqlQuery: SQL },
      { type: "table", table: rainTable },
    ]);
  });

  it("decides by kind, not by its name", () => {
    expect(read([markdownEntry({ kindName: "Table" })]).parts).toEqual([
      { type: "markdown", markdown: TEXT },
    ]);
  });
});

const emptyEntry = { status: 0, result: { kind: 0, kindName: "None" } };
const failedEntry = {
  status: 1,
  process: { sql: { query: SQL } },
  result: { kind: 0, message: 'column "x" does not exist' },
};
const tableWith = (table: unknown, extra = {}) => ({
  status: 0,
  result: { kind: 1, table },
  ...extra,
});
const noRows = { type: "noRows" };

describe("readAnswer: a query that found no rows", () => {
  it.each([
    ["a result of kind 0", emptyEntry],
    [
      "a table without columns, rows and SQL",
      tableWith({ columns: [], rows: [] }),
    ],
    [
      "a saved table without a kind, columns, rows and SQL",
      { result: { table: { columns: [], rows: [] } } },
    ],
  ])("says so for %s", (_, entry) => {
    expect(read([entry])).toMatchObject({
      parts: [noRows],
      hasMissingPart: false,
    });
  });

  it("drops the SQL of a result of kind 0", () => {
    expect(
      read([{ ...emptyEntry, process: { sql: { query: SQL } } }]).parts,
    ).toEqual([noRows]);
  });

  it("keeps one message at the place of the first", () => {
    expect(
      read([emptyEntry, markdownEntry(), emptyEntry]).parts.map(
        (part) => part.type,
      ),
    ).toEqual(["noRows", "markdown"]);
  });

  it("keeps a table with columns and no rows", () => {
    const table = { columns: rainTable.columns, rows: [] };

    expect(read([tableWith(table)]).parts).toEqual([{ type: "table", table }]);
  });

  it("is told from a failed query of the same kind", () => {
    expect(read([failedEntry])).toMatchObject({
      parts: [],
      hasMissingPart: true,
    });
    expect(read([emptyEntry, failedEntry])).toMatchObject({
      parts: [noRows],
      hasMissingPart: true,
    });
  });
});

describe("readAnswer: failed and unreadable entries", () => {
  const types = (entries: unknown, status?: unknown) => {
    const answer = read(entries, status);
    return {
      types: answer.parts.map((part) => part.type),
      hasMissingPart: answer.hasMissingPart,
    };
  };

  it("shows what worked next to failed entries", () => {
    expect(
      types([markdownEntry(), failedEntry, tableEntry(), failedEntry]),
    ).toEqual({ types: ["markdown", "table"], hasMissingPart: true });
  });

  it("shows a successful entry of an answer marked failed", () => {
    expect(types([tableEntry(), failedEntry], 1)).toEqual({
      types: ["table"],
      hasMissingPart: true,
    });
  });

  it.each([1, "Error"])(
    "gives an entry without a status the answer's own: %s",
    (status) => {
      expect(types([tableEntry({ status: undefined })], status)).toEqual({
        types: [],
        hasMissingPart: true,
      });
    },
  );

  it.each([
    ["blank text", { markdown: " \n " }],
    ["no text", { markdown: undefined }],
    ["something other than text", { markdown: { text: "x" } }],
  ])("counts Markdown with %s as missing", (_, extra) => {
    expect(types([tableEntry(), markdownEntry(extra)])).toEqual({
      types: ["table"],
      hasMissingPart: true,
    });
  });

  it.each([
    ["no table", tableWith(undefined)],
    ["no columns", tableWith({ rows: rainTable.rows })],
    ["columns that are not a list", tableWith({ columns: "a", rows: [] })],
    [
      "rows but an empty list of columns",
      tableWith({ ...rainTable, columns: [] }),
    ],
    ["neither a kind nor a table", { status: 0, result: {} }],
    ["no result", { status: 0 }],
    ["nothing", null],
    ["text", "entry"],
  ])("counts an entry with %s as missing", (_, entry) => {
    expect(types([entry])).toEqual({ types: [], hasMissingPart: true });
  });

  it.each([
    ["no table", undefined],
    ["no columns", {}],
    ["an empty table", { columns: [], rows: [] }],
  ])("keeps the SQL of a table entry with %s", (_, table) => {
    expect(
      read([tableWith(table, { process: { sql: { query: SQL } } })]),
    ).toMatchObject({
      parts: [
        { type: "table", table: { columns: [], rows: [] }, sqlQuery: SQL },
      ],
      hasMissingPart: false,
    });
  });

  it.each([
    ["a broken row", { columns: rainTable.columns, rows: [null] }],
    ["no rows", { columns: rainTable.columns }],
  ])("keeps a table with columns and %s", (_, table) => {
    expect(read([tableWith(table)])).toMatchObject({
      parts: [{ type: "table", table }],
      hasMissingPart: false,
    });
  });

  it.each([
    ["no entries", undefined],
    ["null entries", null],
    ["an empty list", []],
    ["entries that are not a list", {}],
  ])("has nothing to show for %s", (_, entries) => {
    expect(types(entries).types).toEqual([]);
  });
});

const unsupportedEntry = (kind: unknown = 5) => ({
  status: 0,
  result: { kind, kindName: "Map_coords" },
});

describe("readAnswer: unsupported kinds", () => {
  it("keeps the place of one between supported parts", () => {
    expect(
      read([markdownEntry(), unsupportedEntry(), tableEntry()]),
    ).toMatchObject({
      parts: [{ type: "markdown" }, { type: "unsupported" }, { type: "table" }],
      hasMissingPart: false,
    });
  });

  it("keeps one for several, at the place of the first", () => {
    expect(
      read([
        unsupportedEntry(3),
        tableEntry(),
        unsupportedEntry(5),
        unsupportedEntry(99),
      ]).parts.map((part) => part.type),
    ).toEqual(["unsupported", "table"]);
  });

  it("reads a table under an unsupported kind as unsupported", () => {
    expect(
      read([{ status: 0, result: { kind: 3, table: rainTable } }]).parts,
    ).toEqual([{ type: "unsupported" }]);
  });

  it("counts a failed entry of an unsupported kind as missing", () => {
    expect(read([{ ...unsupportedEntry(), status: 1 }])).toMatchObject({
      parts: [],
      hasMissingPart: true,
    });
  });
});

const sources = (...ids: string[]) =>
  ids.map((datasetId) => ({ datasetId, name: `Dataset ${datasetId}` }));

describe("readAnswer: sources", () => {
  const sourceIds = (entries: unknown, asked: string[] = ["asked"]) =>
    read(entries, 0, asked).sourceIds;

  it("lists the datasets of every part once", () => {
    expect(
      sourceIds([
        markdownEntry({ sources: sources("A", "B") }),
        markdownEntry({ sources: sources("B", "C") }),
      ]),
    ).toEqual(["A", "B", "C"]);
  });

  it("lists none for an empty list", () => {
    expect(sourceIds([markdownEntry({ sources: [] })])).toEqual([]);
  });

  it.each([
    ["a table", tableEntry()],
    ["Markdown", markdownEntry()],
    ["a query without rows", emptyEntry],
    ["a list that can't be read", markdownEntry({ sources: "A" })],
  ])("uses the asked datasets for %s without a list", (_, entry) => {
    expect(sourceIds([entry])).toEqual(["asked"]);
    expect(sourceIds([entry], [])).toEqual([]);
  });

  it("joins the asked datasets with a returned list", () => {
    expect(sourceIds([tableEntry(), markdownEntry({ sources: [] })])).toEqual([
      "asked",
    ]);
    expect(
      sourceIds([tableEntry(), markdownEntry({ sources: sources("A") })]),
    ).toEqual(["asked", "A"]);
  });

  it("leaves out failed and unsupported entries", () => {
    expect(
      sourceIds([
        { ...markdownEntry({ sources: sources("D") }), status: 1 },
        { status: 0, result: { kind: 5, sources: sources("E") } },
        markdownEntry({ markdown: "", sources: sources("F") }),
        markdownEntry({ sources: sources("A") }),
      ]),
    ).toEqual(["A"]);
  });

  it("skips sources without a dataset ID", () => {
    expect(
      sourceIds([
        markdownEntry({
          sources: [null, { name: "No ID" }, { datasetId: 7 }, ...sources("A")],
        }),
      ]),
    ).toEqual(["A"]);
  });
});
