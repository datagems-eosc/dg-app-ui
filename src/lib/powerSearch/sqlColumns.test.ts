import { describe, expect, it } from "vitest";
import {
  type ColumnUse,
  findColumnUses,
  referenceForQualifier,
  tableFit,
} from "./sqlColumns";
import type { QueryableTable } from "./tables";

/** Column names per table reference index, as written in the SQL. */
const usesOf = (sql: string) =>
  Object.fromEntries(
    [...findColumnUses(sql)].map(([index, uses]) => [
      index,
      uses.map((use) => (use.quoted ? `"${use.name}"` : use.name)),
    ]),
  );

describe("findColumnUses", () => {
  it("finds the columns qualified by a table's alias, with their position", () => {
    const sql = "SELECT mtm.tmin FROM meteo_tmin AS mtm WHERE mtm.time > 1";
    const uses = findColumnUses(sql).get(0);

    expect(uses?.map((use) => use.name)).toEqual(["tmin", "time"]);
    expect(uses?.map(({ start, end }) => sql.slice(start, end))).toEqual([
      "tmin",
      "time",
    ]);
    expect(usesOf(sql)).toEqual({ 0: ["tmin", "time"] });
  });

  it.each([
    [
      "by the table name without an alias",
      "SELECT meteo_tmin.tmin FROM meteo_tmin",
      { 0: ["tmin"] },
    ],
    [
      "in uppercase SQL",
      "SELECT MTM.TMIN FROM METEO_TMIN MTM",
      { 0: ["TMIN"] },
    ],
    [
      "by a schema-qualified name",
      "SELECT public.meteo_tmin.tmin, meteo_tmin.time FROM public.meteo_tmin",
      { 0: ["tmin", "time"] },
    ],
    [
      "by a quoted alias",
      'SELECT "M".tmin, m.tmax FROM meteo_tmin "M"',
      { 0: ["tmin"] },
    ],
    [
      "by a quoted table name",
      'SELECT "Stations".id, stations.x FROM "Stations"',
      { 0: ["id"] },
    ],
    [
      "as a quoted column",
      'SELECT s."OBS_VALUE" FROM losses s',
      { 0: ['"OBS_VALUE"'] },
    ],
    [
      "by an alias equal to a column name",
      "SELECT tmin.tmin FROM meteo_tmin AS tmin",
      { 0: ["tmin"] },
    ],
    [
      "per alias of a table read twice",
      "SELECT a.tmin, b.tmax FROM meteo_tmin a JOIN meteo_tmin b ON a.time = b.time",
      { 0: ["tmin", "time"], 1: ["tmax", "time"] },
    ],
  ])("attributes columns qualified %s", (_case, sql, expected) => {
    expect(usesOf(sql)).toEqual(expected);
  });

  it.each([
    [
      "the same level before an inner subquery",
      "SELECT (SELECT m.tmax FROM meteo_tmax m) FROM meteo_tmin m WHERE m.tmin > 0",
      { 0: ["tmax"], 1: ["tmin"] },
    ],
    [
      "the outer query from a correlated subquery",
      "SELECT a.tmin FROM meteo_tmin a WHERE EXISTS (SELECT 1 FROM meteo_tmax b WHERE b.time = a.time)",
      { 0: ["tmin", "time"], 1: ["time"] },
    ],
    [
      "the innermost containing level",
      "SELECT 1 FROM t1 m WHERE EXISTS (SELECT 1 FROM t2 m WHERE EXISTS (SELECT 1 FROM t3 x WHERE m.b = x.c))",
      { 1: ["b"], 2: ["c"] },
    ],
    [
      "the outermost level when no level contains it",
      "SELECT m.x FROM (SELECT * FROM (SELECT * FROM b m) q) r, (SELECT * FROM a m) s",
      { 1: ["x"] },
    ],
    [
      "a subquery with its own alias",
      "SELECT s.tmin, m.time FROM (SELECT m.tmin FROM meteo_tmin m) s JOIN meteo_tmax m ON true",
      { 0: ["tmin"], 1: ["time"] },
    ],
  ])("resolves a qualifier in %s", (_case, sql, expected) => {
    expect(usesOf(sql)).toEqual(expected);
  });

  it("does not treat a WITH name as a table", () => {
    expect(
      usesOf(
        "WITH f AS (SELECT m.tmin FROM meteo_tmin AS m) SELECT MIN(f.tmin) FROM f",
      ),
    ).toEqual({ 0: ["tmin"] });
  });

  describe("unprefixed columns", () => {
    it.each([
      [
        "functions and date parts",
        "SELECT tmin, DATE(time) FROM meteo_tmin WHERE EXTRACT(YEAR FROM time) = 2020 ORDER BY tmin DESC",
        ["tmin", "time", "time", "tmin"],
      ],
      [
        "keywords",
        "SELECT DISTINCT tmin FROM meteo_tmin WHERE tmin IS NOT NULL AND id IN (1, 2) AND time BETWEEN 1 AND 2 OR NOT true GROUP BY tmin HAVING COUNT(*) > 1 LIMIT 5 OFFSET 1",
        ["tmin", "tmin", "id", "time", "tmin"],
      ],
      [
        "a CASE expression",
        "SELECT CASE WHEN tmin > 0 THEN 'warm' ELSE 'cold' END FROM meteo_tmin",
        ["tmin"],
      ],
      [
        "a window",
        "SELECT AVG(tmin) OVER (PARTITION BY id ORDER BY time ROWS BETWEEN 1 PRECEDING AND CURRENT ROW) FROM meteo_tmin",
        ["tmin", "id", "time"],
      ],
      [
        "output aliases",
        "SELECT tmin AS low, COUNT(*) AS n FROM meteo_tmin ORDER BY low, n",
        ["tmin"],
      ],
      [
        "types",
        "SELECT time::date, CAST(tmin AS numeric) FROM meteo_tmin",
        ["time", "tmin"],
      ],
      [
        "typed literals",
        "SELECT tmin FROM meteo_tmin WHERE time > DATE '2020-01-01' AND time < TIMESTAMP '2021-01-01' + INTERVAL '1 day'",
        ["tmin", "time", "time"],
      ],
      [
        "a time zone",
        "SELECT CAST(time AS TIMESTAMP WITH TIME ZONE) AT TIME ZONE 'UTC' FROM meteo_tmin",
        ["time"],
      ],
      [
        "a number with an exponent",
        "SELECT tmin * 1e5 FROM meteo_tmin",
        ["tmin"],
      ],
      [
        "the table's alias",
        "SELECT m.tmin, tmax FROM meteo_tmin m",
        ["tmin", "tmax"],
      ],
      [
        "an alias equal to a column name",
        "SELECT tmin FROM meteo_tmin AS tmin",
        ["tmin"],
      ],
      [
        "quoted names",
        'SELECT "OBS_VALUE", geo FROM "Losses"',
        ['"OBS_VALUE"', "geo"],
      ],
      [
        "a subquery and its alias",
        "SELECT tmin FROM (SELECT tmin FROM meteo_tmin) s WHERE s.tmin > 0",
        ["tmin", "tmin"],
      ],
      ["uppercase SQL", "SELECT TMIN FROM METEO_TMIN", ["TMIN"]],
    ])("attributes them to the only table around %s", (_case, sql, names) => {
      expect(usesOf(sql)).toEqual({ 0: names });
    });

    it.each([
      ["two tables", "SELECT tmin FROM meteo_tmin JOIN meteo_tmax ON true"],
      ["a pending @mention", "SELECT tmin FROM meteo_tmin JOIN @sta ON true"],
      ["only an @mention", "SELECT tmin FROM @meteo"],
      [
        "a WITH name read as a table",
        "WITH f AS (SELECT tmin FROM meteo_tmin) SELECT tmin FROM f",
      ],
      ["a WITH name alone", "WITH f AS (SELECT 1 AS tmin) SELECT tmin FROM f"],
    ])("attributes none with %s", (_case, sql) => {
      expect(usesOf(sql)).toEqual({});
    });
  });

  it.each([
    ["empty SQL", ""],
    ["an unknown qualifier", "SELECT x.tmin FROM meteo_tmin m"],
    [
      "the table name once it has an alias",
      "SELECT meteo_tmin.tmin FROM meteo_tmin m JOIN b ON true",
    ],
    ["a string literal", "SELECT 'm.tmin' FROM meteo_tmin m JOIN b ON true"],
    ["a comment", "SELECT 1 -- m.tmin\nFROM meteo_tmin m JOIN b ON true"],
    ["a star", "SELECT m.* FROM meteo_tmin m JOIN b ON true"],
    [
      "a schema-qualified function",
      "SELECT m.f(1) FROM meteo_tmin m JOIN b ON true",
    ],
  ])("finds no column in %s", (_case, sql) => {
    expect(usesOf(sql)).toEqual({});
  });
});

describe("unprefixed columns next to aliases and types", () => {
  it.each([
    [
      "an output alias without AS, also used in GROUP BY",
      "SELECT EXTRACT(YEAR FROM time) yr, AVG(tmin) avg_tmin FROM meteo_tmin GROUP BY yr",
      ["time", "tmin"],
    ],
    [
      "a two-word type after ::",
      "SELECT tmin::double precision FROM t",
      ["tmin"],
    ],
    [
      "a two-word type in CAST",
      "SELECT CAST(tmin AS character varying) FROM t",
      ["tmin"],
    ],
    [
      "the first item after DISTINCT ON (…)",
      "SELECT DISTINCT ON (station) station, time FROM t ORDER BY station, time",
      ["station", "station", "time", "station", "time"],
    ],
    [
      "an alias without AS after CASE … END",
      "SELECT CASE WHEN x > 1 THEN 'p' ELSE 'n' END sign FROM t",
      ["x"],
    ],
    [
      "an alias without AS after an array subscript",
      "SELECT arr[1] first_item, x FROM t",
      ["arr", "x"],
    ],
  ])("leaves out %s", (_case, sql, expected) => {
    expect(usesOf(sql)).toEqual({ 0: expected });
  });
});

describe("referenceForQualifier", () => {
  it("resolves a qualifier as findColumnUses does, inner level first", () => {
    const sql =
      "SELECT t.a FROM outer_t t WHERE EXISTS (SELECT t. FROM inner_t t)";
    expect(
      referenceForQualifier(sql, "t", sql.indexOf("t. FROM inner") + 2),
    ).toBe(1);
    expect(referenceForQualifier(sql, "t", sql.indexOf("t.a") + 2)).toBe(0);
    expect(referenceForQualifier(sql, "x", 10)).toBeUndefined();
  });

  it("gives nothing for a WITH name", () => {
    const sql = "WITH w AS (SELECT 1) SELECT w. FROM w";
    expect(
      referenceForQualifier(sql, "w", sql.indexOf("w. FROM") + 2),
    ).toBeUndefined();
  });
});

describe("tableFit", () => {
  const meteoTmin: QueryableTable = {
    key: "era5/tmin-id",
    datasetId: "era5",
    datasetName: "Era5land",
    fileObjectId: "tmin-id",
    name: "meteo_tmin",
    kind: "database",
    sqlNames: ["meteo_tmin"],
    columns: ["id", "tmin", "time", "OBS_VALUE"],
    databaseConnectionId: "conn",
  };
  const use = (name: string, quoted = false): ColumnUse => ({
    name,
    quoted,
    start: 0,
    end: name.length,
  });

  it("fits a table that has every column used", () => {
    expect(tableFit(meteoTmin, [use("tmin"), use("time")])).toEqual({
      fits: true,
      missing: [],
    });
  });

  it("says nothing when the columns are unknown or none is used", () => {
    expect(tableFit({ ...meteoTmin, columns: null }, [use("x")])).toBeNull();
    expect(tableFit(meteoTmin, [])).toBeNull();
  });

  it("matches unquoted names in any case and quoted names exactly", () => {
    expect(
      tableFit(meteoTmin, [
        use("TMIN"),
        use("obs_value"),
        use("OBS_VALUE", true),
      ]),
    ).toEqual({ fits: true, missing: [] });
    expect(tableFit(meteoTmin, [use("Tmin", true)])).toEqual({
      fits: false,
      missing: ["Tmin"],
    });
  });

  it("lists each missing column once, in first-use order", () => {
    expect(
      tableFit(meteoTmin, [
        use("tmax"),
        use("tmin"),
        use("elevation"),
        use("TMAX"),
        use("tmax", true),
      ]),
    ).toEqual({ fits: false, missing: ["tmax", "elevation"] });
  });

  it("fits a table to the columns the SQL uses from it", () => {
    const sql = "SELECT m.tmin, m.time FROM meteo_tmin m JOIN b ON m.id = b.id";
    const uses = findColumnUses(sql).get(0) ?? [];
    expect(tableFit(meteoTmin, uses)).toEqual({ fits: true, missing: [] });
    expect(tableFit({ ...meteoTmin, columns: ["tmax", "time"] }, uses)).toEqual(
      { fits: false, missing: ["tmin", "id"] },
    );
  });
});
