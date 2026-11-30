import { describe, expect, it } from "vitest";
import {
  countContents,
  MAX_PREVIEW_BYTES,
  readDatasetContents,
} from "./datasetContents";

/** Sanitized profile graphs shaped like the dev captures (CSV, Excel, Era5). */
type Node = { id: string; labels: string[]; properties?: object };
type Edge = { from: string; to: string; labels: string[] };

const file = (id: string, labels: string[], properties: object): Node => ({
  id,
  labels: ["Data", "cr:FileObject", ...labels],
  properties,
});
const edge = (from: string, to: string, label: string): Edge => ({
  from,
  to,
  labels: [label],
});

/** A record set whose one column comes from `source`. */
function recordSet(id: string, source: string, properties: object = {}) {
  const column = `${id}-col`;
  return {
    nodes: [
      { id, labels: ["cr:RecordSet"], properties: { name: id, ...properties } },
      {
        id: column,
        labels: ["Column", "cr:Field"],
        properties: { name: "value", dataType: "sc:Integer" },
      },
    ],
    edges: [
      edge(id, column, "field"),
      edge(column, source, "source/fileObject"),
    ],
  };
}

function profile(nodes: Node[], ...parts: { nodes: Node[]; edges: Edge[] }[]) {
  return {
    nodes: [...nodes, ...parts.flatMap((part) => part.nodes)],
    edges: parts.flatMap((part) => part.edges),
  };
}
const links = (...edges: Edge[]) => ({ nodes: [], edges });

const csv = file("csv", ["CSV"], {
  name: "assessment.c130d67a.csv",
  encodingFormat: "text/csv",
  contentSize: "1057461 B",
});

describe("readDatasetContents", () => {
  it("reads a single CSV as one file with its facts and summary", () => {
    const contents = readDatasetContents(
      profile(
        [csv],
        recordSet("rs", "csv", { summary: "Answers", keywords: ["math"] }),
      ),
    );
    expect(contents.noun).toEqual({ one: "file", many: "files" });
    expect(contents.unlinked).toEqual([]);
    expect(contents.items).toHaveLength(1);
    const [item] = contents.items;
    expect(item).toMatchObject({
      sourceId: "csv",
      name: "assessment.c130d67a.csv",
      kind: "file",
      format: "CSV",
      size: "1.0 MB",
      columns: 1,
      downloadId: "csv",
      downloadName: "assessment.c130d67a.csv",
      previewLimit: undefined,
    });
    expect(item.entry?.data.type).toBe("tabular");
    expect(item.summaries).toEqual([
      { id: "rs", name: "rs", summary: "Answers", keywords: ["math"] },
    ]);
  });

  const excel =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const workbook = file("book", ["EXCEL"], {
    name: "Structure and definitions.xlsx",
    encodingFormat: excel,
    contentSize: "231927 B",
  });
  const sheet = (id: string, name: string) =>
    file(id, ["Sheet"], { name, encodingFormat: excel });

  it("opens a one-sheet workbook to its sheet, which keeps the workbook's data", () => {
    // As on dev: the columns name the workbook, the sheet is containedIn it.
    const contents = readDatasetContents(
      profile(
        [workbook, sheet("s1", "Sheet1")],
        recordSet("rs", "book", { summary: "Codes" }),
        links(edge("s1", "book", "containedIn")),
      ),
    );
    expect(contents.noun).toEqual({ one: "sheet", many: "sheets" });
    expect(contents.items).toHaveLength(1);
    const [item] = contents.items;
    expect(item).toMatchObject({
      sourceId: "s1",
      name: "Sheet1",
      kind: "sheet",
      format: "Excel sheet",
      parentName: "Structure and definitions.xlsx",
      downloadId: "book",
      downloadName: "Structure and definitions.xlsx",
      columns: 1,
    });
    expect(item.summaries.map((summary) => summary.summary)).toEqual(["Codes"]);
    expect(contents.unlinked).toEqual([]);
  });

  it("lists every sheet of a workbook, each with its own data, in profile order", () => {
    const contents = readDatasetContents(
      profile(
        [workbook, sheet("s1", "Codes"), sheet("s2", "Notes")],
        recordSet("rs1", "s1"),
        recordSet("rs2", "s2", { keywords: ["notes"] }),
        links(
          edge("s1", "book", "containedIn"),
          edge("s2", "book", "containedIn"),
        ),
      ),
    );
    expect(contents.items.map((item) => [item.name, item.kind])).toEqual([
      ["Codes", "sheet"],
      ["Notes", "sheet"],
    ]);
    expect(contents.items[1].summaries[0].keywords).toEqual(["notes"]);
    expect(contents.items.every((item) => item.downloadId === "book")).toBe(
      true,
    );
  });

  const connection = (id: string, name = "ds_era5_land") => ({
    id,
    labels: ["RelationalDatabase", "Data", "dg:DatabaseConnection"],
    properties: { name, encodingFormat: "text/sql" },
  });
  const table = (id: string, name: string) =>
    file(id, ["Table"], { name, encodingFormat: "text/sql", contentSize: "" });

  it("lists each table once when the same database is connected twice", () => {
    // As Era5 on dev: two identical connections, the record sets describe the
    // second copy of each table.
    const contents = readDatasetContents(
      profile(
        [
          connection("db1"),
          connection("db2"),
          table("a1", "meteo_tmax"),
          table("b1", "landcover"),
          table("b2", "landcover"),
          table("a2", "meteo_tmax"),
        ],
        recordSet("rs-a", "a2", { summary: "Daily maxima" }),
        recordSet("rs-b", "b2"),
        links(
          edge("a1", "db1", "containedIn"),
          edge("b1", "db1", "containedIn"),
          edge("b2", "db2", "containedIn"),
          edge("a2", "db2", "containedIn"),
        ),
      ),
    );
    expect(contents.noun).toEqual({ one: "table", many: "tables" });
    expect(contents.items.map((item) => [item.sourceId, item.name])).toEqual([
      ["a2", "meteo_tmax"],
      ["b2", "landcover"],
    ]);
    expect(contents.items[0]).toMatchObject({
      kind: "table",
      format: "Table",
      downloadId: undefined,
      columns: 1,
    });
    expect(contents.items[0].summaries[0].summary).toBe("Daily maxima");
    expect(contents.unlinked).toEqual([]);
  });

  it("keeps tables of different databases apart even with the same names", () => {
    const contents = readDatasetContents(
      profile(
        [
          connection("db1", "north"),
          connection("db2", "south"),
          table("n", "readings"),
          table("s", "readings"),
        ],
        links(edge("n", "db1", "containedIn"), edge("s", "db2", "containedIn")),
      ),
    );
    expect(contents.items.map((item) => item.sourceId)).toEqual(["n", "s"]);
  });

  it("keeps two workbooks with the same name apart, each sheet downloading its own", () => {
    const book = (id: string) =>
      file(id, ["EXCEL"], { name: "Report.xlsx", encodingFormat: excel });
    const contents = readDatasetContents(
      profile(
        [book("b1"), sheet("s1", "Sheet1"), book("b2"), sheet("s2", "Sheet1")],
        recordSet("rs1", "s1"),
        recordSet("rs2", "s2"),
        links(edge("s1", "b1", "containedIn"), edge("s2", "b2", "containedIn")),
      ),
    );
    expect(
      contents.items.map((item) => [
        item.sourceId,
        item.parentName,
        item.downloadId,
      ]),
    ).toEqual([
      ["s1", "Report.xlsx", "b1"],
      ["s2", "Report.xlsx", "b2"],
    ]);
  });

  it("keeps databases with the same name on different hosts apart, under their own connection", () => {
    const on = (id: string, host: string) => ({
      ...connection(id),
      properties: { ...connection(id).properties, host },
    });
    const contents = readDatasetContents(
      profile(
        [
          on("db1", "db-a.example.org"),
          on("db2", "db-b.example.org"),
          table("a1", "meteo_tmax"),
          table("a2", "meteo_tmax"),
        ],
        links(
          edge("a1", "db1", "containedIn"),
          edge("a2", "db2", "containedIn"),
        ),
      ),
    );
    expect(
      contents.items.map((item) => [item.sourceId, item.parentName]),
    ).toEqual([
      ["a1", "ds_era5_land (db-a.example.org)"],
      ["a2", "ds_era5_land (db-b.example.org)"],
    ]);
    expect(contents.severalParents).toBe(true);
  });

  it("merges connections only when every property but the identifier matches", () => {
    const contents = readDatasetContents(
      profile(
        [
          connection("db1"),
          {
            ...connection("db2"),
            properties: { ...connection("db2").properties, "@id": "other" },
          },
          table("a1", "meteo_tmax"),
          table("a2", "meteo_tmax"),
        ],
        links(
          edge("a1", "db1", "containedIn"),
          edge("a2", "db2", "containedIn"),
        ),
      ),
    );
    expect(contents.items.map((item) => item.sourceId)).toEqual(["a1"]);
    expect(contents.items[0].parentName).toBeUndefined();
    expect(contents.severalParents).toBe(false);
  });

  it("keeps a file inside another file flat without workbook evidence", () => {
    const contents = readDatasetContents(
      profile(
        [
          file("zip", [], {
            name: "bundle.zip",
            encodingFormat: "application/zip",
          }),
          file("inner", [], { name: "inner.csv", encodingFormat: "text/csv" }),
        ],
        links(edge("inner", "zip", "containedIn")),
      ),
    );
    expect(contents.items.map((item) => [item.sourceId, item.kind])).toEqual([
      ["zip", "file"],
      ["inner", "file"],
    ]);
  });

  it("reads a sheet from a spreadsheet container without the EXCEL label", () => {
    const contents = readDatasetContents(
      profile(
        [
          file("book", [], { name: "a.xlsx", encodingFormat: excel }),
          file("s1", [], { name: "Data" }),
        ],
        links(edge("s1", "book", "containedIn")),
      ),
    );
    expect(contents.items.map((item) => [item.sourceId, item.kind])).toEqual([
      ["s1", "sheet"],
    ]);
  });

  it("keeps entries that share a FileObject id selectable, without preview or download", () => {
    const contents = readDatasetContents(
      profile(
        [
          file("dup", ["PDF"], {
            name: "a.pdf",
            encodingFormat: "application/pdf",
            contentSize: "10 B",
          }),
          file("dup", ["PDF"], {
            name: "b.pdf",
            encodingFormat: "application/pdf",
            contentSize: "10 B",
          }),
          file("ok", ["PDF"], {
            name: "c.pdf",
            encodingFormat: "application/pdf",
            contentSize: "10 B",
          }),
        ],
        recordSet("rs", "dup", { summary: "Which one?" }),
      ),
    );
    const ids = contents.items.map((item) => item.id);
    expect(new Set(ids).size).toBe(3);
    const [a, b, c] = contents.items;
    for (const item of [a, b]) {
      expect(item).toMatchObject({ ambiguous: true, summaries: [] });
      expect(item.entry).toBeUndefined();
      expect(item.downloadId).toBeUndefined();
    }
    expect(c).toMatchObject({
      sourceId: "ok",
      ambiguous: false,
      downloadId: "ok",
    });
    expect(c.entry?.data.type).toBe("pdf");
    expect(contents.unlinked.map((summary) => summary.id)).toEqual(["rs"]);
  });

  it("stays a flat list without usable containedIn relationships", () => {
    const contents = readDatasetContents(
      profile(
        [
          csv,
          // Named like sheets and tables, but nothing says they are.
          file("x", [], { name: "Sheet1", encodingFormat: "text/csv" }),
          file("y", [], { name: "workbook.xlsx/Sheet2" }),
          file("z", [], { name: "in-a-folder.pdf" }),
          {
            id: "folder",
            labels: ["Data", "cr:FileSet"],
            properties: { name: "pdfs" },
          },
        ],
        links(
          edge("x", "missing", "containedIn"),
          edge("z", "folder", "containedIn"),
          { from: "y", labels: ["containedIn"] } as Edge,
        ),
      ),
    );
    expect(contents.items.map((item) => [item.sourceId, item.kind])).toEqual([
      ["csv", "file"],
      ["x", "file"],
      ["y", "file"],
      ["z", "file"],
    ]);
    expect(contents.noun.many).toBe("files");
    expect(contents.sameFormat).toBe(false);
  });

  it("calls a mix of files and tables files", () => {
    const contents = readDatasetContents(
      profile(
        [csv, connection("db"), table("t", "readings")],
        links(edge("t", "db", "containedIn")),
      ),
    );
    expect(contents.items.map((item) => item.kind)).toEqual(["file", "table"]);
    expect(contents.noun.many).toBe("files");
  });

  it("keeps summaries it cannot link to an item", () => {
    const contents = readDatasetContents(
      profile(
        [
          file("p1", ["PDF"], { name: "1.pdf" }),
          file("p2", ["PDF"], { name: "2.pdf" }),
        ],
        {
          nodes: [
            {
              id: "rs",
              labels: ["cr:RecordSet"],
              properties: { name: "1.pdf", summary: "A calculus problem" },
            },
          ],
          edges: [],
        },
      ),
    );
    // Not linked by the profile, so not attached by name either.
    expect(contents.items.every((item) => item.summaries.length === 0)).toBe(
      true,
    );
    expect(contents.unlinked).toEqual([
      { id: "rs", name: "1.pdf", summary: "A calculus problem", keywords: [] },
    ]);
  });

  it("counts original files and listed tables from the same items", () => {
    // A workbook with its own data and two sheets is one file; a database
    // connected twice lists, and counts, its table once.
    const contents = readDatasetContents(
      profile(
        [
          workbook,
          sheet("s1", "Codes"),
          sheet("s2", "Notes"),
          csv,
          connection("db1"),
          connection("db2"),
          table("t1", "readings"),
          table("t2", "readings"),
        ],
        recordSet("rs", "book"),
        recordSet("rs1", "s1"),
        recordSet("rs2", "s2"),
        links(
          edge("s1", "book", "containedIn"),
          edge("s2", "book", "containedIn"),
          edge("t1", "db1", "containedIn"),
          edge("t2", "db2", "containedIn"),
        ),
      ),
    );
    expect(contents.items).toHaveLength(5);
    expect(countContents(contents)).toEqual({ files: 2, tables: 1 });
  });

  it("counts each file whose id the profile repeats", () => {
    const pdf = (name: string) =>
      file("dup", ["PDF"], { name, encodingFormat: "application/pdf" });
    expect(
      countContents(readDatasetContents(profile([pdf("a.pdf"), pdf("b.pdf")]))),
    ).toEqual({ files: 2, tables: 0 });
  });

  it("tells an empty profile from an unreadable one", () => {
    expect(readDatasetContents(null)).toMatchObject({
      items: [],
      unreadable: false,
    });
    expect(readDatasetContents({ nodes: [], edges: [] }).unreadable).toBe(
      false,
    );
    expect(readDatasetContents("not json")).toMatchObject({
      items: [],
      unreadable: true,
    });
  });

  it("keeps same-named tables of one connection apart, each with its own summary", () => {
    const inSchema = (id: string, schema: string) =>
      file(id, ["Table"], {
        name: "readings",
        schema,
        encodingFormat: "text/sql",
      });
    const contents = readDatasetContents(
      profile(
        [connection("db"), inSchema("t1", "north"), inSchema("t2", "south")],
        recordSet("rs1", "t1", { summary: "North readings" }),
        recordSet("rs2", "t2", { summary: "South readings" }),
        links(edge("t1", "db", "containedIn"), edge("t2", "db", "containedIn")),
      ),
    );
    expect(
      contents.items.map((item) => [
        item.sourceId,
        item.summaries.map((summary) => summary.summary),
      ]),
    ).toEqual([
      ["t1", ["North readings"]],
      ["t2", ["South readings"]],
    ]);
  });

  it("pairs copies of a twice-connected database by table identity, not name alone", () => {
    const inSchema = (id: string, schema: string) =>
      file(id, ["Table"], {
        name: "readings",
        schema,
        encodingFormat: "text/sql",
      });
    const contents = readDatasetContents(
      profile(
        [
          connection("db1"),
          connection("db2"),
          inSchema("n1", "north"),
          inSchema("s1", "south"),
          inSchema("s2", "south"),
          inSchema("n2", "north"),
        ],
        recordSet("rs-n", "n2", { summary: "North" }),
        recordSet("rs-s", "s1", { summary: "South" }),
        links(
          edge("n1", "db1", "containedIn"),
          edge("s1", "db1", "containedIn"),
          edge("s2", "db2", "containedIn"),
          edge("n2", "db2", "containedIn"),
        ),
      ),
    );
    expect(
      contents.items.map((item) => [
        item.sourceId,
        item.summaries.map((summary) => summary.summary),
      ]),
    ).toEqual([
      ["n2", ["North"]],
      ["s1", ["South"]],
    ]);
    expect(countContents(contents).tables).toBe(2);
  });

  it("lists every table of the Era5 shape once: 14 tables over two identical connections", () => {
    const names = Array.from({ length: 14 }, (_, index) => `meteo_${index}`);
    const contents = readDatasetContents(
      profile(
        [
          connection("db1"),
          connection("db2"),
          ...names.map((name, index) => table(`a${index}`, name)),
          ...names.map((name, index) => table(`b${index}`, name)),
        ],
        ...names.map((name, index) =>
          recordSet(`rs${index}`, `b${index}`, { summary: name }),
        ),
        links(
          ...names.flatMap((_, index) => [
            edge(`a${index}`, "db1", "containedIn"),
            edge(`b${index}`, "db2", "containedIn"),
          ]),
        ),
      ),
    );
    expect(contents.items.map((item) => item.name)).toEqual(names);
    expect(contents.items.every((item) => item.summaries.length === 1)).toBe(
      true,
    );
    expect(countContents(contents).tables).toBe(14);
  });

  it("gives every row its own key even when real ids look like generated ones", () => {
    const pdf = (id: string, name: string) =>
      file(id, ["PDF"], {
        name,
        encodingFormat: "application/pdf",
        contentSize: "10 B",
      });
    const contents = readDatasetContents(
      profile([pdf("x", "a.pdf"), pdf("x", "b.pdf"), pdf("x#1", "c.pdf")]),
    );
    const ids = contents.items.map((item) => item.id);
    expect(new Set(ids).size).toBe(3);
    const real = contents.items[2];
    expect(real).toMatchObject({
      sourceId: "x#1",
      downloadId: "x#1",
      ambiguous: false,
    });
    expect(real.entry?.id).toBe("x#1");
  });

  it.each([
    [
      "a password",
      { password: "hunter2", user: "admin" },
      ["hunter2", "admin"],
    ],
    [
      "a connection string",
      { url: "postgresql://admin:hunter2@db.example.org/era5" },
      ["hunter2", "admin", "postgresql://"],
    ],
    [
      "credentials in the host",
      { host: "admin:hunter2@db.example.org:5432" },
      ["hunter2", "admin"],
    ],
  ])("never names a connection by %s", (_, secret, hidden) => {
    const contents = readDatasetContents(
      profile(
        [
          connection("db1"),
          {
            ...connection("db2"),
            properties: { ...connection("db2").properties, ...secret },
          },
          table("a1", "meteo_tmax"),
          table("a2", "meteo_tmax"),
        ],
        links(
          edge("a1", "db1", "containedIn"),
          edge("a2", "db2", "containedIn"),
        ),
      ),
    );
    const labels = contents.items.map((item) => item.parentName ?? "");
    expect(new Set(labels).size).toBe(2);
    for (const label of labels)
      for (const value of hidden) expect(label).not.toContain(value);
  });

  it("names connections by safe host and database, else by number", () => {
    const on = (id: string, properties: object) => ({
      ...connection(id),
      properties: { ...connection(id).properties, ...properties },
    });
    const read = (a: object, b: object) =>
      readDatasetContents(
        profile(
          [on("db1", a), on("db2", b), table("a1", "t"), table("a2", "t")],
          links(
            edge("a1", "db1", "containedIn"),
            edge("a2", "db2", "containedIn"),
          ),
        ),
      ).items.map((item) => item.parentName);
    expect(
      read(
        { host: "admin:pw@db-a.example.org:5432" },
        { host: "db-b.example.org" },
      ),
    ).toEqual([
      "ds_era5_land (db-a.example.org)",
      "ds_era5_land (db-b.example.org)",
    ]);
    expect(read({ database: "era5_a" }, { database: "era5_b" })).toEqual([
      "ds_era5_land (era5_a)",
      "ds_era5_land (era5_b)",
    ]);
    expect(read({ port: 1 }, { port: 2 })).toEqual([
      "ds_era5_land (Connection 1)",
      "ds_era5_land (Connection 2)",
    ]);
  });

  describe("a one-sheet workbook's preview", () => {
    const book = (labels: string[], encodingFormat: string, size?: string) =>
      file("book", ["EXCEL", ...labels], {
        name: "data.xlsx",
        encodingFormat,
        ...(size !== undefined && { contentSize: size }),
      });
    const read = (
      container: Node,
      ...parts: { nodes: Node[]; edges: Edge[] }[]
    ) =>
      readDatasetContents(
        profile(
          [container, sheet("s1", "Sheet1")],
          ...parts,
          links(edge("s1", "book", "containedIn")),
        ),
      ).items;

    it.each([
      ["unknown", undefined],
      ["over 10 MB", `${MAX_PREVIEW_BYTES + 1} B`],
      ["small", "10 B"],
    ])(
      "never inherits a JSON or PDF original-byte preview (size %s)",
      (_, size) => {
        for (const mime of ["application/json", "application/pdf"]) {
          const [item] = read(book([], mime, size));
          expect(item.kind).toBe("sheet");
          expect(item.entry).toBeUndefined();
          expect(item.previewLimit).toBeUndefined();
        }
      },
    );

    it("inherits a tabular preview whatever the workbook's size", () => {
      for (const size of [undefined, `${MAX_PREVIEW_BYTES + 1} B`]) {
        const [item] = read(
          book([], excel, size),
          recordSet("rs", "book", { summary: "Codes" }),
        );
        expect(item.entry?.data.type).toBe("tabular");
        expect(item.previewLimit).toBeUndefined();
        expect(item.columns).toBe(1);
        expect(item.summaries.map((summary) => summary.summary)).toEqual([
          "Codes",
        ]);
      }
    });
  });

  it.each([
    ["application/pdf", `${MAX_PREVIEW_BYTES} B`, undefined],
    ["application/pdf", `${MAX_PREVIEW_BYTES + 1} B`, "tooLarge"],
    ["application/json", `${MAX_PREVIEW_BYTES} B`, undefined],
    ["application/json", `${MAX_PREVIEW_BYTES + 1} B`, "tooLarge"],
    ["text/csv", `${MAX_PREVIEW_BYTES + 1} B`, undefined],
    ["application/pdf", undefined, "sizeUnknown"],
    ["application/pdf", "0 B", "sizeUnknown"],
    ["application/json", "-5 B", "sizeUnknown"],
    ["application/json", "about 3 MB", "sizeUnknown"],
    ["text/csv", undefined, undefined],
  ])("caps the preview of %s at 10 MB (size %s: %s)", (mime, size, limit) => {
    const contents = readDatasetContents(
      profile([
        file("f", [], {
          name: "big",
          encodingFormat: mime,
          ...(size !== undefined && { contentSize: size }),
        }),
      ]),
    );
    expect(contents.items[0].previewLimit).toBe(limit);
  });
});
