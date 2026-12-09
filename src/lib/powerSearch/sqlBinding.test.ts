import { describe, expect, it } from "vitest";
import {
  bindTables,
  findLimitIssues,
  findTableMention,
  findTableReferences,
} from "./sqlBinding";
import { decodeQueryableTables, type QueryableTable } from "./tables";

describe("findTableReferences", () => {
  it("finds the tables after FROM and JOIN, with their exact position", () => {
    const sql = "SELECT a.x FROM tmean a JOIN tmin AS b ON a.d = b.d";
    const refs = findTableReferences(sql);

    expect(refs.map((ref) => ref.name)).toEqual(["tmean", "tmin"]);
    expect(sql.slice(refs[0].start, refs[0].end)).toBe("tmean");
    expect(refs.map((ref) => ref.hasAlias)).toEqual([true, true]);
  });
});

describe("findTableReferences edge cases", () => {
  const names = (sql: string) => findTableReferences(sql).map((r) => r.name);

  it("reads every table of a FROM list", () => {
    expect(names("SELECT * FROM a, b AS y, c WHERE a.x = 1")).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("keeps schema-qualified and quoted names exact", () => {
    const refs = findTableReferences(
      'SELECT * FROM public.tmean JOIN "Stations" s ON true',
    );
    expect(refs.map((r) => r.name)).toEqual(["public.tmean", "Stations"]);
    expect(refs.map((r) => r.lastPart)).toEqual(["tmean", '"Stations"']);
    expect(refs[0].hasAlias).toBe(false);
  });

  it("ignores FROM inside strings, comments and function calls", () => {
    expect(
      names(
        "SELECT EXTRACT(YEAR FROM d), 'from x' -- from y\n /* join z */ FROM t WHERE substring(n from 2) = 'a'",
      ),
    ).toEqual(["t"]);
  });

  it("does not treat a clause keyword as an alias", () => {
    const [ref] = findTableReferences("SELECT * FROM t WHERE x > 1 LIMIT 5");
    expect(ref).toMatchObject({ name: "t", hasAlias: false });
  });

  it("does not treat a name defined by WITH as a table", () => {
    expect(
      names(`WITH city_coords AS (SELECT * FROM cities),
  "Filtered" AS (SELECT * FROM meteo_tmin JOIN city_coords c ON true)
SELECT * FROM "Filtered" f JOIN city_coords ON true JOIN meteo_tp ON true`),
    ).toEqual(["cities", "meteo_tmin", "meteo_tp"]);
    expect(
      names("WITH RECURSIVE t(n) AS (SELECT 1 FROM seed) SELECT * FROM t"),
    ).toEqual(["seed"]);
  });

  it("skips placeholders that are already bound", () => {
    expect(names("SELECT * FROM {{arg1}} a JOIN t ON true")).toEqual(["t"]);
  });
});

const table = (
  datasetId: string,
  name: string,
  extra: Partial<QueryableTable> = {},
): QueryableTable => ({
  key: `${datasetId}/${extra.fileObjectId ?? `${name}-id`}`,
  datasetId,
  datasetName: datasetId.toUpperCase(),
  fileObjectId: `${name}-id`,
  name,
  kind: "csv",
  sqlNames: [name],
  ...extra,
});

const TMEAN = table("era5", "tmean", {
  kind: "database",
  databaseConnectionId: "conn-1",
});
const TMIN = table("era5", "tmin", {
  kind: "database",
  databaseConnectionId: "conn-1",
});
const STATIONS_A = table("meteo", "stations", {
  fileObjectId: "a1f00000-0000-4000-8000-000000000001",
});
const STATIONS_B = table("hydro", "stations", {
  fileObjectId: "ad100000-0000-4000-8000-000000000001",
});

describe("bindTables", () => {
  it("binds a name that matches exactly one table, and builds the request", () => {
    const sql = "SELECT tmean.d, b.v FROM tmean JOIN tmin b ON tmean.d = b.d";
    const binding = bindTables(sql, [TMEAN, TMIN, STATIONS_A], {});

    expect(binding.rows.map((row) => [row.name, row.status])).toEqual([
      ["tmean", "matched"],
      ["tmin", "matched"],
    ]);
    expect(binding.request).toEqual({
      query:
        "SELECT tmean.d, b.v FROM {{arg1}} AS tmean JOIN {{arg2}} b ON tmean.d = b.d",
      arguments: [
        {
          argName: "arg1",
          datasetId: "era5",
          fileObjectId: "tmean-id",
          databaseConnectionId: "conn-1",
        },
        {
          argName: "arg2",
          datasetId: "era5",
          fileObjectId: "tmin-id",
          databaseConnectionId: "conn-1",
        },
      ],
    });
  });

  it("blocks a name found in several datasets until the user chooses", () => {
    const sql = "SELECT * FROM stations";
    const blocked = bindTables(sql, [STATIONS_A, STATIONS_B], {});
    expect(blocked.request).toBeNull();
    expect(blocked.rows[0]).toMatchObject({
      status: "ambiguous",
      candidates: [STATIONS_A, STATIONS_B],
    });

    const chosen = bindTables(sql, [STATIONS_A, STATIONS_B], {
      stations: STATIONS_B.key,
    });
    expect(chosen.rows[0]).toMatchObject({
      status: "chosen",
      table: STATIONS_B,
    });
    expect(chosen.request).toEqual({
      query: "SELECT * FROM {{arg1}} AS stations",
      arguments: [
        {
          argName: "arg1",
          datasetId: "hydro",
          fileObjectId: STATIONS_B.fileObjectId,
        },
      ],
    });
  });

  it("blocks a name that matches no table of the selected datasets", () => {
    const binding = bindTables("SELECT * FROM temperatures t", [TMEAN], {});
    expect(binding.rows[0]).toMatchObject({
      name: "temperatures",
      status: "unmatched",
      candidates: [],
    });
    expect(binding.request).toBeNull();

    const chosen = bindTables("SELECT * FROM temperatures t", [TMEAN], {
      temperatures: TMEAN.key,
    });
    expect(chosen.request?.query).toBe("SELECT * FROM {{arg1}} t");
  });

  it("matches the exact case of quoted names and folds unquoted names", () => {
    const tables = decodeQueryableTables("meteo", {
      distributions: [
        { id: "connection-id", kind: 3 },
        {
          id: "rain-id",
          name: "Rain",
          kind: 1,
          labels: ["Table"],
          containedIn: ["connection-id"],
        },
      ],
    });
    const sql = 'SELECT * FROM "Rain" a JOIN RAIN b ON true';
    expect(bindTables(sql, tables, {}).request?.query).toBe(
      "SELECT * FROM {{arg1}} a JOIN {{arg1}} b ON true",
    );
    const wrongCase = 'SELECT * FROM RAIN a JOIN "rain" b ON true';
    expect(
      bindTables(wrongCase, tables, { rain: tables[0].key }).request,
    ).toBeNull();
  });

  it("ignores a choice for a table that is no longer selected", () => {
    const binding = bindTables(
      "SELECT * FROM stations",
      [STATIONS_A, STATIONS_B],
      {
        stations: "gone/stations-id",
      },
    );
    expect(binding.rows[0].status).toBe("ambiguous");
  });

  it("uses one argument for a table read twice", () => {
    const binding = bindTables(
      "SELECT * FROM tmean a JOIN tmean b ON true",
      [TMEAN],
      {},
    );
    expect(binding.request?.query).toBe(
      "SELECT * FROM {{arg1}} a JOIN {{arg1}} b ON true",
    );
    expect(binding.request?.arguments).toHaveLength(1);
  });

  it("binds grouped joins and every comma source after a join condition", () => {
    const sql =
      "SELECT * FROM (tmean a JOIN tmin b USING (day)) JOIN tmean c ON a.day IN (c.day, b.day), stations";
    const tables = [TMEAN, TMIN, STATIONS_A];
    expect(bindTables(sql, tables, {}).request?.query).toBe(
      "SELECT * FROM ({{arg1}} a JOIN {{arg2}} b USING (day)) JOIN {{arg1}} c ON a.day IN (c.day, b.day), {{arg3}} AS stations",
    );
    const pending = sql.replace(/stations$/, "@sta");
    expect(findTableMention(pending, pending.length)?.value).toBe("@sta");
    expect(bindTables(pending, tables, {})).toMatchObject({
      pendingMention: true,
      request: null,
    });
    expect(
      bindTables(sql.replace(/stations$/, "generate_series(1, 2)"), tables, {})
        .request,
    ).toBeNull();
  });

  it("has no request when the SQL names no table", () => {
    const binding = bindTables("SELECT 1", [TMEAN], {});
    expect(binding.rows).toEqual([]);
    expect(binding.request).toBeNull();
  });
});

describe("findLimitIssues", () => {
  it("accepts one plain SELECT, with or without a closing semicolon", () => {
    expect(findLimitIssues("SELECT * FROM t WHERE x = 'a; union'; ")).toEqual(
      [],
    );
  });

  it("warns about a read-only CTE with a quoted semicolon and about set operations", () => {
    expect(
      findLimitIssues("WITH x AS (SELECT ';' FROM t) SELECT * FROM x;"),
    ).toEqual(["with", "subquery"]);
    expect(findLimitIssues("SELECT a FROM t UNION SELECT a FROM u")).toEqual([
      "set-operation",
    ]);
  });

  it.each([
    ["DELETE FROM t", "not-select"],
    ["SELECT * FROM t; SELECT * FROM t", "several-statements"],
    ["WITH x AS (SELECT * FROM t) DELETE FROM t", "not-select"],
    [
      "WITH removed AS (DELETE FROM t RETURNING *) SELECT * FROM removed",
      "not-select",
    ],
    ["SELECT * INTO new_table FROM t", "select-into"],
  ])("rejects %s with %s", (sql, issue) => {
    expect(findLimitIssues(sql)).toContain(issue);
  });
});

it("does not run a partially typed @ table alongside a valid table", () => {
  expect(
    bindTables("SELECT * FROM tmean JOIN @sta", [TMEAN], {}).request,
  ).toBeNull();
});

it("binds identical table names independently and keeps the selected connection", () => {
  const database = {
    ...STATIONS_B,
    databaseConnectionId: "hydro-connection",
    kind: "database" as const,
  };
  const sql = 'SELECT * FROM "stations" a JOIN "stations" b ON a.id = b.id';
  const refs = findTableReferences(sql);
  const links = refs.map(({ start, end }, index) => ({
    from: start,
    to: end,
    tableKey: [STATIONS_A.key, database.key][index],
  }));
  expect(bindTables(sql, [STATIONS_A, database], {}, links).request).toEqual({
    query: "SELECT * FROM {{arg1}} a JOIN {{arg2}} b ON a.id = b.id",
    arguments: [
      {
        argName: "arg1",
        datasetId: "meteo",
        fileObjectId: STATIONS_A.fileObjectId,
      },
      {
        argName: "arg2",
        datasetId: "hydro",
        fileObjectId: STATIONS_B.fileObjectId,
        databaseConnectionId: "hydro-connection",
      },
    ],
  });
  expect(bindTables(sql, [STATIONS_A], {}, links).request).toBeNull();
});

it("blocks two dataset contexts for the same file instead of dropping an argument", () => {
  const shared = table("hydro", "stations", {
    fileObjectId: STATIONS_A.fileObjectId,
  });
  const sql = 'SELECT * FROM "stations" a JOIN "stations" b ON a.id = b.id';
  const [first, second] = findTableReferences(sql);
  const links = [
    { from: first.start, to: first.end, tableKey: STATIONS_A.key },
    { from: second.start, to: second.end, tableKey: shared.key },
  ];

  const binding = bindTables(sql, [STATIONS_A, shared], {}, links);
  expect(binding.rows.map(({ table }) => table?.datasetId)).toEqual([
    STATIONS_A.datasetId,
    shared.datasetId,
  ]);
  expect(binding).toMatchObject({ conflictingFile: true, request: null });
});

it("blocks a shared file with different database connections", () => {
  const secondConnection = table("era5", "other", {
    fileObjectId: TMEAN.fileObjectId,
    databaseConnectionId: "conn-2",
    kind: "database",
  });
  expect(
    bindTables(
      "SELECT * FROM tmean JOIN other ON true",
      [TMEAN, secondConnection],
      {},
    ),
  ).toMatchObject({ conflictingFile: true, request: null });
});

it.each([
  "SELECT * FROM t -- JOIN @sta",
  "SELECT * FROM t /* JOIN @sta",
  "SELECT 'FROM @sta",
  'SELECT * FROM "@sta',
  "SELECT $$FROM @sta",
  "SELECT $body$FROM @sta",
  "SELECT E'quote\\' FROM @sta",
  "SELECT * FROM t /* outer /* inner */ JOIN @sta",
  "SELECT EXTRACT(YEAR FROM @sta",
  "SELECT * FROM t WHERE @sta",
])("ignores @ inside text or outside a table position in %s", (sql) => {
  expect(findTableMention(sql, sql.length)).toBeUndefined();
});

it("does not rebind an editor choice after its dataset leaves the selection", () => {
  const sql = 'SELECT * FROM "stations"';
  const [ref] = findTableReferences(sql);
  const selections = [
    { from: ref.start, to: ref.end, tableKey: STATIONS_B.key },
  ];
  expect(bindTables(sql, [STATIONS_A], {}, selections).request).toBeNull();
});
