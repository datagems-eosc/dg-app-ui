import { describe, expect, it } from "vitest";
import { formatSql } from "./formatSql";
import { tokenize } from "./sqlBinding";

const shape = (sql: string) =>
  tokenize(sql, { keepComments: true }).map(({ kind, value }) => [kind, value]);

const format = (sql: string) => {
  const formatted = formatSql(sql);
  expect(shape(formatted)).toEqual(shape(sql));
  expect(formatSql(formatted)).toBe(formatted);
  return formatted;
};

const lines = (...rows: string[]) => rows.join("\n");

describe("formatSql", () => {
  it("lays out the Era5land answer one clause per line", () => {
    const sql =
      "SELECT DATE(mtm.time) AS day, MIN(mtm.tmin) - 273.15 AS min_temperature_celsius, MAX(mtx.tmax) - 273.15 AS max_temperature_celsius FROM meteo_tmin AS mtm JOIN meteo_tmax AS mtx ON mtm.time = mtx.time AND mtm.latitude = mtx.latitude AND mtm.longitude = mtx.longitude WHERE (ROUND(CAST(mtm.latitude AS DECIMAL), 1), ROUND(CAST(mtm.longitude AS DECIMAL), 1)) IN ((38.0, 23.7)) AND EXTRACT(YEAR FROM mtm.time) = 2020 AND EXTRACT(MONTH FROM mtm.time) = 7 GROUP BY DATE(mtm.time) ORDER BY DATE(mtm.time)";
    expect(format(sql)).toBe(
      lines(
        "SELECT DATE(mtm.time) AS day,",
        "  MIN(mtm.tmin) - 273.15 AS min_temperature_celsius,",
        "  MAX(mtx.tmax) - 273.15 AS max_temperature_celsius",
        "FROM meteo_tmin AS mtm",
        "JOIN meteo_tmax AS mtx ON mtm.time = mtx.time",
        "  AND mtm.latitude = mtx.latitude",
        "  AND mtm.longitude = mtx.longitude",
        "WHERE (ROUND(CAST(mtm.latitude AS DECIMAL), 1), ROUND(CAST(mtm.longitude AS DECIMAL), 1)) IN ((38.0, 23.7))",
        "  AND EXTRACT(YEAR FROM mtm.time) = 2020",
        "  AND EXTRACT(MONTH FROM mtm.time) = 7",
        "GROUP BY DATE(mtm.time)",
        "ORDER BY DATE(mtm.time)",
      ),
    );
  });

  it("returns empty or whitespace-only input unchanged", () => {
    expect(formatSql("")).toBe("");
    expect(formatSql("  \n\t ")).toBe("  \n\t ");
  });

  it("leaves SQL with neighbouring string literals as it is", () => {
    const sql = "SELECT 'a'\n'b' AS x FROM t WHERE a = 1 AND b = 2";
    expect(formatSql(sql)).toBe(sql);
  });

  it("leaves keywords inside string literals and quoted names alone", () => {
    expect(
      format(
        `SELECT "FROM a AND b" FROM t WHERE note = 'a FROM b AND c' AND x = E'it\\'s WHERE'`,
      ),
    ).toBe(
      lines(
        `SELECT "FROM a AND b"`,
        "FROM t",
        "WHERE note = 'a FROM b AND c'",
        "  AND x = E'it\\'s WHERE'",
      ),
    );
  });

  it("keeps comments as written and breaks the line after a -- comment", () => {
    expect(
      format(
        "-- daily minimum\nSELECT a, -- first item\n b /* FROM x */ FROM t WHERE x = -- why\n 1 AND y = 2",
      ),
    ).toBe(
      lines(
        "-- daily minimum",
        "SELECT a, -- first item",
        "  b /* FROM x */",
        "FROM t",
        "WHERE x = -- why",
        "  1",
        "  AND y = 2",
      ),
    );
  });

  it("keeps the AND of BETWEEN on its line and breaks the next AND and OR", () => {
    expect(
      format(
        "SELECT a FROM t WHERE x BETWEEN 1 AND 5 AND y NOT BETWEEN 2 AND 3 OR z = 1 GROUP BY a HAVING COUNT(*) > 1 AND MAX(b) BETWEEN 0 AND 9",
      ),
    ).toBe(
      lines(
        "SELECT a",
        "FROM t",
        "WHERE x BETWEEN 1 AND 5",
        "  AND y NOT BETWEEN 2 AND 3",
        "  OR z = 1",
        "GROUP BY a",
        "HAVING COUNT(*) > 1",
        "  AND MAX(b) BETWEEN 0 AND 9",
      ),
    );
  });

  it("starts each join, with its modifiers, on a new line", () => {
    expect(
      format(
        "SELECT LEFT(a.name, 3) FROM a LEFT OUTER JOIN b ON a.id = b.id OR a.x = b.x CROSS JOIN c NATURAL FULL JOIN d INNER JOIN e USING (id)",
      ),
    ).toBe(
      lines(
        "SELECT LEFT(a.name, 3)",
        "FROM a",
        "LEFT OUTER JOIN b ON a.id = b.id",
        "  OR a.x = b.x",
        "CROSS JOIN c",
        "NATURAL FULL JOIN d",
        "INNER JOIN e USING (id)",
      ),
    );
  });

  it("puts set operators and the next SELECT on their own lines", () => {
    expect(
      format(
        "SELECT a, b FROM t UNION ALL SELECT a, b FROM u INTERSECT SELECT 1, 2 EXCEPT DISTINCT SELECT 3, 4 ORDER BY a, b LIMIT 10 OFFSET 5",
      ),
    ).toBe(
      lines(
        "SELECT a,",
        "  b",
        "FROM t",
        "UNION ALL",
        "SELECT a,",
        "  b",
        "FROM u",
        "INTERSECT",
        "SELECT 1,",
        "  2",
        "EXCEPT DISTINCT",
        "SELECT 3,",
        "  4",
        "ORDER BY a, b",
        "LIMIT 10",
        "OFFSET 5",
      ),
    );
  });

  it("breaks before WINDOW, FETCH and RETURNING but not inside OVER or IS DISTINCT FROM", () => {
    expect(
      format(
        "SELECT rank() OVER (PARTITION BY a ORDER BY b) FROM t WHERE a IS DISTINCT FROM b WINDOW w AS (ORDER BY a) FETCH FIRST 5 ROWS ONLY",
      ),
    ).toBe(
      lines(
        "SELECT rank() OVER (PARTITION BY a ORDER BY b)",
        "FROM t",
        "WHERE a IS DISTINCT FROM b",
        "WINDOW w AS (ORDER BY a)",
        "FETCH FIRST 5 ROWS ONLY",
      ),
    );
    expect(format("INSERT INTO t (a, b) VALUES (1, 2) RETURNING id, a")).toBe(
      lines("INSERT INTO t (a, b) VALUES (1, 2)", "RETURNING id, a"),
    );
  });

  it("ends a statement at ; and starts the next one fresh", () => {
    expect(
      format("SELECT 1 WHERE a = 1; WITH x AS (SELECT 2) SELECT * FROM x;"),
    ).toBe(
      lines(
        "SELECT 1",
        "WHERE a = 1;",
        "WITH x AS (",
        "  SELECT 2",
        ")",
        "SELECT *",
        "FROM x;",
      ),
    );
  });

  it("indents a subquery as its own level and closes it at the outer line's indent", () => {
    expect(
      format(
        "SELECT a, (SELECT MAX(b) FROM u WHERE u.a = t.a AND u.c IN (1, 2)) AS top FROM t WHERE a IN (SELECT a FROM v WHERE x = 1 AND y = 2) AND b = 3",
      ),
    ).toBe(
      lines(
        "SELECT a,",
        "  (",
        "    SELECT MAX(b)",
        "    FROM u",
        "    WHERE u.a = t.a",
        "      AND u.c IN (1, 2)",
        "  ) AS top",
        "FROM t",
        "WHERE a IN (",
        "  SELECT a",
        "  FROM v",
        "  WHERE x = 1",
        "    AND y = 2",
        ")",
        "  AND b = 3",
      ),
    );
  });

  it("lays out a WITH query: each CTE on its own line, bodies indented", () => {
    expect(
      format(
        "with hot (day, t) as (select day, max(t) from m group by day), cold as materialized (values (1, 2), (3, 4)) select h.day, c.t from hot h cross join cold c where h.t > 30 and c.t < 0 order by h.day",
      ),
    ).toBe(
      lines(
        "with hot (day, t) as (",
        "  select day,",
        "    max(t)",
        "  from m",
        "  group by day",
        "),",
        "cold as materialized (",
        "  values (1, 2), (3, 4)",
        ")",
        "select h.day,",
        "  c.t",
        "from hot h",
        "cross join cold c",
        "where h.t > 30",
        "  and c.t < 0",
        "order by h.day",
      ),
    );
  });

  it("indents derived tables and subqueries inside function calls, but not WITHIN GROUP", () => {
    expect(
      format(
        "SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY v), COALESCE((SELECT MAX(x) FROM u), 0) AS m FROM (SELECT a FROM t -- inner\n) s JOIN (SELECT b FROM u) v ON s.a = v.b",
      ),
    ).toBe(
      lines(
        "SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY v),",
        "  COALESCE((",
        "    SELECT MAX(x)",
        "    FROM u",
        "  ), 0) AS m",
        "FROM (",
        "  SELECT a",
        "  FROM t -- inner",
        ") s",
        "JOIN (",
        "  SELECT b",
        "  FROM u",
        ") v ON s.a = v.b",
      ),
    );
  });

  it("keeps placeholders, mentions, casts and operators glued as written", () => {
    expect(
      format(
        "SELECT t.time::date AS day,{{arg1}} FROM @era5land.meteo_tmin t WHERE t.time>={{arg2}} AND t.v <> $$a AND b$$ AND @tmax.v != 1",
      ),
    ).toBe(
      lines(
        "SELECT t.time::date AS day,",
        "  {{arg1}}",
        "FROM @era5land.meteo_tmin t",
        "WHERE t.time>={{arg2}}",
        "  AND t.v <> $$a AND b$$",
        "  AND @tmax.v != 1",
      ),
    );
  });

  it("does not throw on unbalanced brackets or an unterminated quote", () => {
    expect(format("SELECT (a FROM t WHERE x = 1 AND y = 2")).toBe(
      "SELECT (a FROM t WHERE x = 1 AND y = 2",
    );
    expect(format("SELECT a) FROM t WHERE b = 'open AND c")).toBe(
      lines("SELECT a)", "FROM t", "WHERE b = 'open AND c"),
    );
    expect(format('SELECT * FROM (SELECT "a FROM t')).toBe(
      lines("SELECT *", "FROM (", '  SELECT "a FROM t'),
    );
  });

  it("reformats already formatted or oddly spaced SQL to the same layout", () => {
    const formatted = lines(
      "SELECT a,",
      "  b",
      "FROM t",
      "WHERE a IN (",
      "  SELECT a",
      "  FROM v",
      ")",
      "  AND b = 1",
    );
    expect(format(formatted)).toBe(formatted);
    expect(
      format(
        "SELECT\ta ,\r\n b\n\n   FROM t WHERE a IN(SELECT a FROM v)AND b = 1",
      ),
    ).toBe(
      lines(
        "SELECT a ,",
        "  b",
        "FROM t",
        "WHERE a IN(",
        "  SELECT a",
        "  FROM v",
        ")",
        "  AND b = 1",
      ),
    );
  });

  it("puts a comment on its own line where the source did", () => {
    expect(format("SELECT a,\n-- second\nb FROM t")).toBe(
      lines("SELECT a,", "  -- second", "  b", "FROM t"),
    );
  });
});
