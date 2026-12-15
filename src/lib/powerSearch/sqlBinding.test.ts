import { describe, expect, it } from "vitest";
import {
  bindTables,
  closeTableMatch,
  findLimitIssues,
  findTableMention,
  findTableReferences,
  tokenize,
} from "./sqlBinding";
import type { QueryableTable } from "./tables";

describe("tokenize", () => {
  it("keeps comments as tokens only when asked", () => {
    const sql = "SELECT a -- note\nFROM t /* b */";
    expect(tokenize(sql).map((token) => token.kind)).not.toContain("comment");
    expect(
      tokenize(sql, { keepComments: true })
        .filter((token) => token.kind === "comment")
        .map((token) => token.value),
    ).toEqual(["-- note", "/* b */"]);
  });
});

describe("findTableReferences", () => {
  const names = (sql: string) =>
    findTableReferences(sql).map((ref) => ref.name);

  it("finds the tables after FROM and JOIN, with their exact position", () => {
    const sql = "SELECT a.x FROM tmean a JOIN tmin AS b ON a.d = b.d";
    const refs = findTableReferences(sql);

    expect(refs.map((ref) => ref.name)).toEqual(["tmean", "tmin"]);
    expect(sql.slice(refs[0].start, refs[0].end)).toBe("tmean");
    expect(refs.map((ref) => ref.hasAlias)).toEqual([true, true]);
  });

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

  it.each([
    ["SELECT * FROM meteo_tmin AS mtm", "mtm"],
    ["SELECT * FROM meteo_tmin mtm WHERE true", "mtm"],
    ["SELECT * FROM meteo_tmin AS MTM", "mtm"],
    ['SELECT * FROM meteo_tmin AS "Mtm"', "Mtm"],
    ['SELECT * FROM "Meteo" "M x"', "M x"],
    ["SELECT * FROM meteo_tmin", null],
    ["SELECT * FROM meteo_tmin WHERE true", null],
    ["SELECT * FROM public.meteo_tmin JOIN t ON true", null],
  ])("reads the alias of %s", (sql, alias) => {
    expect(findTableReferences(sql)[0].alias).toBe(alias);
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
  columns: null,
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
  it.each(["IS DISTINCT FROM", "is /* comparison */ not distinct from"])(
    "binds table sources around the %s comparison",
    (operator) => {
      const sql = `SELECT tmean.d ${operator} tmin.d FROM tmean JOIN tmin ON tmean.d ${operator} tmin.d`;
      expect(bindTables(sql, [TMEAN, TMIN], {}).request?.query).toBe(
        `SELECT tmean.d ${operator} tmin.d FROM {{arg1}} AS tmean JOIN {{arg2}} AS tmin ON tmean.d ${operator} tmin.d`,
      );
    },
  );

  it.each([
    [
      "ANTI JOIN tmin ON tmean.d = tmin.d",
      "ANTI JOIN {{arg2}} AS tmin ON tmean.d = tmin.d",
    ],
    [
      "SEMI JOIN tmin ON tmean.d = tmin.d",
      "SEMI JOIN {{arg2}} AS tmin ON tmean.d = tmin.d",
    ],
    ["POSITIONAL JOIN tmin", "POSITIONAL JOIN {{arg2}} AS tmin"],
    [
      "ASOF JOIN tmin ON tmean.d >= tmin.d",
      "ASOF JOIN {{arg2}} AS tmin ON tmean.d >= tmin.d",
    ],
    [
      "QUALIFY row_number() OVER (ORDER BY tmean.d) = 1",
      "QUALIFY row_number() OVER (ORDER BY tmean.d) = 1",
    ],
  ])("inserts an alias before %s", (suffix, boundSuffix) => {
    const sql = `SELECT * FROM tmean ${suffix}`;
    expect(bindTables(sql, [TMEAN, TMIN], {}).request?.query).toBe(
      `SELECT * FROM {{arg1}} AS tmean ${boundSuffix}`,
    );
  });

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
    const rain = table("meteo", "Rain", { sqlNames: ["Rain"] });
    const sql = 'SELECT * FROM "Rain" a JOIN RAIN b ON true';
    expect(bindTables(sql, [rain], {}).request?.query).toBe(
      "SELECT * FROM {{arg1}} a JOIN {{arg1}} b ON true",
    );
    const wrongCase = 'SELECT * FROM RAIN a JOIN "rain" b ON true';
    expect(
      bindTables(wrongCase, [rain], { rain: rain.key }).request,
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
  });

  it.each([
    ["(SELECT * FROM tmean) PIVOT (max(d) FOR d IN (1))", "unsupported-source"],
    ["tmean PIVOT (max(d) FOR d IN (1))", "unsupported-source"],
    ["tmean UNPIVOT (v FOR k IN (d))", "unsupported-source"],
    ["@sta", "pending-mention"],
    ["generate_series(1, 2)", "unsupported-source"],
    ["generate_series(1, 2), @sta", "pending-mention"],
  ])("blocks the source %s with %s", (source, blocker) => {
    const sql = `SELECT * FROM (tmean a JOIN tmin b USING (day)) JOIN tmean c ON a.day IN (c.day, b.day), ${source}`;
    expect(bindTables(sql, [TMEAN, TMIN], {})).toMatchObject({
      blocker,
      request: null,
    });
  });

  it("has no request when the SQL names no table", () => {
    const binding = bindTables("SELECT 1", [TMEAN], {});
    expect(binding).toEqual({ rows: [], blocker: "no-table", request: null });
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

  it.each([
    ["dataset", "another-dataset", "conn-1"],
    ["connection", "era5", "conn-2"],
  ])(
    "blocks the same file with a different %s",
    (_kind, datasetId, databaseConnectionId) => {
      const other = table(datasetId, "other", {
        fileObjectId: TMEAN.fileObjectId,
        databaseConnectionId,
        kind: "database",
      });
      expect(
        bindTables(
          "SELECT * FROM tmean JOIN other ON true",
          [TMEAN, other],
          {},
        ),
      ).toMatchObject({ blocker: "conflicting-file", request: null });
    },
  );
});

describe("findTableMention", () => {
  it("finds a mention in a comma source after a grouped join", () => {
    const sql = "SELECT * FROM (tmean a JOIN tmin b USING (day)), @sta";
    expect(findTableMention(sql, sql.length)?.value).toBe("@sta");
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
});

describe("findLimitIssues", () => {
  it.each([
    "",
    "SELECT a FROM t",
    "SELECT COUNT(*) AS n FROM t",
    "SELECT a FROM t WHERE x = 'a; union'; ",
    "SELECT s.a FROM (SELECT a FROM t) s",
    "WITH x AS (SELECT a FROM t) SELECT a FROM x",
    "WITH x AS (SELECT ';' FROM t) SELECT b FROM x;",
    "WITH RECURSIVE x (n) AS (SELECT 1 FROM t) SELECT n FROM x",
    "(SELECT a FROM t) UNION ALL (SELECT a FROM u)",
    "SELECT CAST(t.time AS TIMESTAMP WITH TIME ZONE) AS ts FROM t",
    "SELECT x.n FROM unnest(ARRAY[1, 2]) WITH ORDINALITY AS x(v, n)",
    "SELECT t.copy, t.call FROM t",
  ])("accepts %j without a warning", (sql) => {
    expect(findLimitIssues(sql)).toEqual({ blocked: false, warnings: [] });
  });

  it.each(["SELECT * FROM t", "SELECT t.* FROM t", "SELECT a, * FROM t"])(
    "warns that %j selects every column",
    (sql) => {
      expect(findLimitIssues(sql)).toEqual({
        blocked: false,
        warnings: ["select-star"],
      });
    },
  );

  it("warns about a plain UNION, INTERSECT or EXCEPT once, and allows Run", () => {
    expect(
      findLimitIssues(
        "SELECT a FROM t UNION SELECT a FROM u INTERSECT SELECT a FROM v",
      ),
    ).toEqual({ blocked: false, warnings: ["set-operation"] });
  });

  it.each([
    "DELETE FROM t",
    "SELECT * FROM t; SELECT * FROM t",
    "SELECT EXISTS (WITH x AS (SELECT * FROM t) SELECT * FROM x) FROM t",
    "WITH x AS (SELECT * FROM t) DELETE FROM t",
    "WITH removed AS (DELETE FROM t RETURNING *) SELECT * FROM removed",
    "WITH x AS (SELECT a FROM t)",
    "SELECT * INTO new_table FROM t",
  ])("blocks %s", (sql) => {
    expect(findLimitIssues(sql).blocked).toBe(true);
  });
});

describe("WITH queries", () => {
  it("binds the real tables and leaves the WITH names alone", () => {
    const binding = bindTables(
      "WITH f AS (SELECT m.tmin FROM tmin AS m) SELECT MIN(f.tmin) FROM f",
      [TMEAN, TMIN],
      {},
    );
    expect(binding.rows.map((row) => row.name)).toEqual(["tmin"]);
    expect(binding.blocker).toBeNull();
    expect(binding.request?.query).toBe(
      "WITH f AS (SELECT m.tmin FROM {{arg1}} AS m) SELECT MIN(f.tmin) FROM f",
    );
  });
});

describe("schema prefix", () => {
  it("matches public.tmin to the table tmin", () => {
    const binding = bindTables(
      "SELECT t.x FROM public.tmin t",
      [TMEAN, TMIN],
      {},
    );
    expect(binding.rows[0]).toMatchObject({ status: "matched", table: TMIN });
  });
});

describe("closeTableMatch", () => {
  it("offers the one table a small typo away", () => {
    expect(closeTableMatch("tmn", [TMEAN, TMIN])).toBe(TMIN);
    expect(closeTableMatch("meteo_tmn", [table("e", "meteo_tmin")])?.name).toBe(
      "meteo_tmin",
    );
  });

  it("offers the table a quoted name differs from only in case", () => {
    expect(closeTableMatch('"Tmean"', [TMEAN, TMIN])).toBe(TMEAN);
  });

  describe("with the columns the SQL uses", () => {
    const meteoTmin = table("e", "meteo_tmin", {
      columns: ["id", "tmin", "time"],
    });
    const meteoTmax = table("e", "meteo_tmax", {
      columns: ["id", "tmax", "time"],
    });
    const use = (name: string) => ({
      name,
      quoted: false,
      start: 0,
      end: name.length,
    });

    it("offers a close table only when it has those columns", () => {
      expect(closeTableMatch("meteo_tmn", [meteoTmin], [use("tmin")])).toBe(
        meteoTmin,
      );
      expect(
        closeTableMatch("meteo_tmn", [meteoTmin], [use("tmax")]),
      ).toBeUndefined();
    });

    it("offers the close table that fits among equally close ones", () => {
      expect(
        closeTableMatch("meteo_tm", [meteoTmin, meteoTmax], [use("tmax")]),
      ).toBe(meteoTmax);
      expect(
        closeTableMatch("meteo_tm", [meteoTmin, meteoTmax], [use("time")]),
      ).toBeUndefined();
    });

    it("still offers a close table whose columns are unknown, or with no column used", () => {
      const unknown = { ...meteoTmin, columns: null };
      expect(closeTableMatch("meteo_tmn", [unknown], [use("tmax")])).toBe(
        unknown,
      );
      expect(closeTableMatch("meteo_tmn", [meteoTmin], [])).toBe(meteoTmin);
    });
  });

  it("offers nothing for a distant or ambiguous name", () => {
    expect(closeTableMatch("stations", [TMEAN, TMIN])).toBeUndefined();
    expect(
      closeTableMatch("tma", [table("e", "tmx"), table("e", "tmy")]),
    ).toBeUndefined();
  });
});
