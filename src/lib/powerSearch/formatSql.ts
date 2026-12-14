import { type Token, tokenize } from "./sqlBinding";

const CLAUSES = new Set([
  "from",
  "where",
  "having",
  "limit",
  "offset",
  "window",
  "fetch",
  "returning",
  "union",
  "intersect",
  "except",
]);
const CONDITIONS = new Set(["where", "having", "on"]);
const JOIN_MODIFIERS = new Set([
  "left",
  "right",
  "full",
  "inner",
  "cross",
  "natural",
  "outer",
]);

interface Level {
  indent: number;
  /** Bracket depth of the level's own tokens. */
  depth: number;
  clause: string;
  started: boolean;
  between: boolean;
}

const level = (indent: number, depth: number): Level => ({
  indent,
  depth,
  clause: "",
  started: false,
  between: false,
});

const lower = (token: Token | undefined) =>
  token?.kind === "word" ? token.value.toLowerCase() : "";

/** Index of the nearest non-comment token before (`by` -1) or after (+1). */
function step(tokens: Token[], index: number, by: 1 | -1) {
  let at = index + by;
  while (tokens[at]?.kind === "comment") at += by;
  return at;
}

const neighbour = (tokens: Token[], index: number, by: 1 | -1) =>
  lower(tokens[step(tokens, index, by)]);

/** True for the first word of `[modifiers] JOIN`, e.g. `LEFT` in `LEFT OUTER JOIN`. */
function startsJoin(tokens: Token[], index: number) {
  if (JOIN_MODIFIERS.has(neighbour(tokens, index, -1))) return false;
  let at = index;
  while (JOIN_MODIFIERS.has(lower(tokens[at]))) at = step(tokens, at, 1);
  return lower(tokens[at]) === "join";
}

function layout(sql: string, tokens: Token[]) {
  const levels = [level(0, 0)];
  const brackets: { query: boolean; cte: boolean; indent: number }[] = [];
  let out = "";
  let lineIndent = 0;
  let pending: number | null = null;
  tokens.forEach((token, index) => {
    const current = levels[levels.length - 1];
    const { indent } = current;
    const word = lower(token);
    const atLevel = brackets.length === current.depth;
    const first = atLevel && !current.started && token.kind !== "comment";
    if (first) current.started = true;
    let own: number | null = null;
    let after: number | null = null;
    let opens: { query: boolean; cte: boolean } | null = null;
    if (token.kind === "comment") {
      if (token.value.startsWith("--")) after = indent + 2;
    } else if (token.value === "(") {
      const cte =
        atLevel &&
        current.clause === "with" &&
        ["as", "materialized"].includes(neighbour(tokens, index, -1));
      const next = neighbour(tokens, index, 1);
      opens = { query: cte || next === "select" || next === "with", cte };
    } else if (token.value === ")") {
      const bracket = brackets.pop();
      if (bracket?.query) {
        levels.pop();
        own = bracket.indent;
        if (bracket.cte) levels[levels.length - 1].clause = "cte";
      }
    } else if (atLevel) {
      if (current.clause === "cte" && token.value !== ",") {
        if (word) own = indent;
        current.clause = "";
      }
      if (word === "with" && first) {
        current.clause = "with";
      } else if (
        word === "from" &&
        neighbour(tokens, index, -1) === "distinct"
      ) {
        // `IS DISTINCT FROM` compares; it does not start a clause.
      } else if (word === "select" || CLAUSES.has(word)) {
        own = first ? null : indent;
        current.clause = word;
      } else if (
        (word === "group" || word === "order") &&
        neighbour(tokens, index, 1) === "by"
      ) {
        own = indent;
        current.clause = word;
      } else if (word === "join" || JOIN_MODIFIERS.has(word)) {
        if (startsJoin(tokens, index)) own = indent;
        if (word === "join") current.clause = "join";
      } else if (word === "on" && current.clause === "join") {
        current.clause = "on";
      } else if (word === "between") {
        current.between = true;
      } else if (word === "and" && current.between) {
        current.between = false;
      } else if (
        (word === "and" || word === "or") &&
        CONDITIONS.has(current.clause)
      ) {
        own = indent + 2;
      } else if (token.value === "," && current.clause === "select") {
        after = indent + 2;
      } else if (token.value === "," && current.clause === "cte") {
        after = indent;
        current.clause = "with";
      } else if (token.value === ";") {
        after = indent;
        Object.assign(current, level(indent, current.depth));
      }
    }
    if (index > 0) {
      const source = sql.slice(tokens[index - 1].end, token.start);
      const trailing =
        token.kind === "comment" && own === null && !source.includes("\n");
      if (first && pending !== null) own = indent;
      const breakAt = trailing ? null : (own ?? pending);
      if (breakAt === null) {
        out += source ? " " : "";
      } else {
        out += `\n${" ".repeat(breakAt)}`;
        lineIndent = breakAt;
      }
      if (trailing) after = pending ?? after;
    }
    out += sql.slice(token.start, token.end);
    if (opens) {
      brackets.push({ ...opens, indent: lineIndent });
      if (opens.query) {
        levels.push(level(lineIndent + 2, brackets.length));
        after = lineIndent + 2;
      }
    }
    pending = after;
  });
  return out;
}

const shape = (tokens: Token[]) =>
  tokens.map(({ kind, value }) => `${kind}:${value}`).join("\n");

const isString = (token: Token | undefined) =>
  token?.kind === "punct" && token.value === "'";

/**
 * Lays out one-line SQL for reading: one clause per line, select items and
 * `AND`/`OR` conditions on indented lines, subqueries indented. Token text is
 * never changed; when the result would tokenize differently, the input is
 * returned as it was.
 */
export function formatSql(sql: string): string {
  if (!sql.trim()) return sql;
  try {
    const tokens = tokenize(sql, { keepComments: true });
    // Two string literals with a line break between them are one string in
    // PostgreSQL; collapsing the break would change that, so leave them.
    if (tokens.some((token, i) => isString(token) && isString(tokens[i + 1]))) {
      return sql;
    }
    const formatted = layout(sql, tokens);
    const same =
      shape(tokenize(formatted, { keepComments: true })) === shape(tokens);
    return same ? formatted : sql;
  } catch {
    return sql;
  }
}
