import type { ColumnUse } from "./sqlColumns";
import { type QueryableTable, tableFit } from "./tables";

export interface TableReference {
  /** Dot-joined name with unquoted parts folded to lowercase. */
  name: string;
  choiceKey: string;
  hasQuotedPart: boolean;
  /** The last part as written, e.g. `tmean` or `"Stations"`. */
  lastPart: string;
  start: number;
  end: number;
  hasAlias: boolean;
  /** The alias after the table, folded to lowercase unless quoted. */
  alias: string | null;
}

export type Token = {
  kind: "word" | "quoted" | "punct" | "mention" | "comment";
  value: string;
  start: number;
  end: number;
};

const WORD = /[A-Za-z_][A-Za-z0-9_$]*/y;
const MENTION = /@(?:[\p{L}\p{M}\p{N}_.$]|-(?!-))*/uy;
const DOLLAR_QUOTE = /\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/y;

function blockCommentEnd(sql: string, start: number) {
  let depth = 1;
  let i = start + 2;
  while (i < sql.length && depth > 0) {
    if (sql.startsWith("/*", i)) {
      depth += 1;
      i += 2;
    } else if (sql.startsWith("*/", i)) {
      depth -= 1;
      i += 2;
    } else {
      i += 1;
    }
  }
  return i;
}

function quotedEnd(sql: string, start: number, escaped = false) {
  const quote = sql[start];
  let end = start + 1;
  while (end < sql.length) {
    if (
      (escaped && sql[end] === "\\") ||
      (sql[end] === quote && sql[end + 1] === quote)
    ) {
      end += 2;
    } else if (sql[end] === quote) {
      return end + 1;
    } else {
      end += 1;
    }
  }
  return sql.length;
}

/**
 * Splits SQL into words, quoted names, punctuation and `@` mentions. A string
 * literal becomes one `'` token spanning the literal. Comments are dropped
 * unless `keepComments` is set, then each is one `comment` token.
 */
export function tokenize(sql: string, { keepComments = false } = {}): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < sql.length) {
    const char = sql[i];
    if (/\s/.test(char)) {
      i += 1;
    } else if (sql.startsWith("--", i) || sql.startsWith("/*", i)) {
      const line = sql.startsWith("--", i);
      const next = line ? sql.indexOf("\n", i) : blockCommentEnd(sql, i);
      const end = line && next === -1 ? sql.length : next;
      if (keepComments) {
        tokens.push({
          kind: "comment",
          value: sql.slice(i, end),
          start: i,
          end,
        });
      }
      i = end;
    } else if (
      char === "'" ||
      ((char === "E" || char === "e") && sql[i + 1] === "'")
    ) {
      const escaped = char !== "'";
      const end = quotedEnd(sql, escaped ? i + 1 : i, escaped);
      tokens.push({ kind: "punct", value: "'", start: i, end });
      i = end;
    } else if (char === '"') {
      const end = quotedEnd(sql, i);
      tokens.push({
        kind: "quoted",
        value: sql
          .slice(i + 1, sql[end - 1] === '"' ? end - 1 : end)
          .replaceAll('""', '"'),
        start: i,
        end,
      });
      i = end;
    } else {
      WORD.lastIndex = i;
      DOLLAR_QUOTE.lastIndex = i;
      const match = WORD.exec(sql);
      const delimiter = char === "$" ? DOLLAR_QUOTE.exec(sql)?.[0] : undefined;
      if (match) {
        tokens.push({
          kind: "word",
          value: match[0],
          start: i,
          end: i + match[0].length,
        });
        i += match[0].length;
      } else if (delimiter) {
        const close = sql.indexOf(delimiter, i + delimiter.length);
        const end = close === -1 ? sql.length : close + delimiter.length;
        tokens.push({ kind: "punct", value: "'", start: i, end });
        i = end;
      } else if (char === "@") {
        MENTION.lastIndex = i;
        const value = MENTION.exec(sql)?.[0] ?? "@";
        const end = i + value.length;
        tokens.push({ kind: "mention", value, start: i, end });
        i = end;
      } else if (sql.startsWith("{{", i)) {
        const close = sql.indexOf("}}", i);
        const end = close === -1 ? sql.length : close + 2;
        tokens.push({ kind: "punct", value: "{{", start: i, end });
        i = end;
      } else {
        tokens.push({ kind: "punct", value: char, start: i, end: i + 1 });
        i += 1;
      }
    }
  }
  return tokens;
}

const FROM_END_WORDS = [
  "where",
  "group",
  "order",
  "having",
  "limit",
  "offset",
  "union",
  "intersect",
  "except",
  "window",
  "fetch",
  "for",
  "qualify",
];

const CLAUSE_WORDS = new Set([
  ...FROM_END_WORDS,
  "on",
  "using",
  "join",
  "inner",
  "left",
  "right",
  "full",
  "outer",
  "cross",
  "natural",
  "anti",
  "semi",
  "positional",
  "asof",
  "pivot",
  "unpivot",
  "lateral",
  "select",
  "from",
  "tablesample",
]);

const isWord = (token: Token | undefined, value: string) =>
  token?.kind === "word" && token.value.toLowerCase() === value;

const isIdentifier = (token: Token | undefined) =>
  token?.kind === "quoted" ||
  (token?.kind === "word" && !CLAUSE_WORDS.has(token.value.toLowerCase()));

const namePart = (token: Token) =>
  token.kind === "quoted" ? token.value : token.value.toLowerCase();

function scanTables(sql: string) {
  const tokens = tokenize(sql);
  const refs: TableReference[] = [];
  const mentions: Token[] = [];
  let unsupportedSource = false;

  const readTable = (index: number): number => {
    const first = tokens[index];
    if (first?.kind === "mention") {
      mentions.push(first);
      return index + 1;
    }
    if (
      !isIdentifier(first) ||
      isWord(first, "only") ||
      (isWord(first, "rows") && isWord(tokens[index + 1], "from")) ||
      isWord(first, "with")
    ) {
      unsupportedSource = true;
      return index;
    }
    const parts = [first];
    let i = index + 1;
    while (isPunctuation(tokens[i], ".") && isIdentifier(tokens[i + 1])) {
      parts.push(tokens[i + 1]);
      i += 2;
    }
    if (isPunctuation(tokens[i], "(") || isPunctuation(tokens[i], ".")) {
      unsupportedSource = true;
    }
    const last = parts[parts.length - 1];
    let alias: Token | undefined;
    if (isWord(tokens[i], "as") && isIdentifier(tokens[i + 1])) {
      alias = tokens[i + 1];
      i += 2;
    } else if (isIdentifier(tokens[i])) {
      alias = tokens[i];
      i += 1;
    }
    refs.push({
      name: parts.map(namePart).join("."),
      choiceKey: parts
        .map((part) =>
          part.kind === "quoted"
            ? sql.slice(part.start, part.end)
            : namePart(part),
        )
        .join("."),
      hasQuotedPart: parts.some((part) => part.kind === "quoted"),
      lastPart: sql.slice(last.start, last.end),
      start: first.start,
      end: last.end,
      hasAlias: alias !== undefined,
      alias: alias ? namePart(alias) : null,
    });
    return i;
  };

  const scopes: ("query" | "from" | "expression")[] = ["query"];
  let expectSource = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (expectSource && isWord(token, "lateral")) continue;
    if (isPunctuation(token, "(")) {
      const subquery = isWord(tokens[i + 1], "select");
      scopes.push(subquery ? "query" : expectSource ? "from" : "expression");
      expectSource = expectSource && !subquery;
      continue;
    }
    if (expectSource) {
      expectSource = false;
      const next = readTable(i);
      if (next > i) {
        i = next - 1;
        continue;
      }
    }
    if (isPunctuation(token, "[")) {
      scopes.push("expression");
    } else if (isPunctuation(token, ")") || isPunctuation(token, "]")) {
      if (scopes.length > 1) scopes.pop();
    } else if (scopes.at(-1) !== "expression") {
      if (isWord(token, "from")) {
        const beforeDistinct = isWord(tokens[i - 2], "not") ? i - 3 : i - 2;
        if (
          isWord(tokens[i - 1], "distinct") &&
          isWord(tokens[beforeDistinct], "is")
        ) {
          continue;
        }
        scopes[scopes.length - 1] = "from";
        expectSource = true;
      } else if (
        token.kind === "word" &&
        FROM_END_WORDS.includes(token.value.toLowerCase())
      ) {
        scopes[scopes.length - 1] = "query";
      } else if (scopes.at(-1) === "from") {
        if (
          isWord(token, "pivot") ||
          isWord(token, "unpivot") ||
          isWord(token, "tablesample")
        ) {
          unsupportedSource = true;
        }
        expectSource = isWord(token, "join") || isPunctuation(token, ",");
      }
    }
  }
  return {
    refs,
    mentions,
    unsupportedSource: unsupportedSource || expectSource,
  };
}

export function findTableReferences(sql: string): TableReference[] {
  return scanTables(sql).refs;
}

export function findTableMention(sql: string, position: number) {
  return scanTables(sql).mentions.find(
    ({ start, end }) => position > start && position <= end,
  );
}

export interface EvaluateArgument {
  argName: string;
  datasetId: string;
  fileObjectId: string;
  databaseConnectionId?: string;
}

export interface EvaluateRequest {
  query: string;
  arguments: EvaluateArgument[];
}

export interface SqlTableSelection {
  from: number;
  to: number;
  tableKey: string;
}

export type BindingRow = { id: string; selectedInEditor: boolean } & (
  | {
      name: string;
      status: "matched" | "chosen";
      table: QueryableTable;
      candidates: QueryableTable[];
    }
  | {
      name: string;
      status: "ambiguous" | "needs-choice" | "unmatched";
      table: null;
      candidates: QueryableTable[];
    }
);

export type BindingBlocker =
  | "pending-mention"
  | "unsupported-source"
  | "conflicting-file"
  | "no-table";

export type TableBinding = { rows: BindingRow[] } & (
  | { blocker: BindingBlocker; request: null }
  | { blocker: null; request: EvaluateRequest | null }
);

/**
 * Binds each table name in the SQL to one table of the selected datasets:
 * the user's choice, otherwise the only table with exactly that name. A name
 * with several or no exact matches stays unbound and blocks the run.
 */
export function bindTables(
  sql: string,
  tables: QueryableTable[],
  choices: Record<string, string>,
  selections: readonly SqlTableSelection[] = [],
  { catalogueComplete = true }: { catalogueComplete?: boolean } = {},
): TableBinding {
  const scanned = scanTables(sql);
  const { mentions, unsupportedSource } = scanned;
  // Names a WITH clause defines are the query's own, not tables to bind.
  const own = withNames(tokenize(sql)) ?? new Set<string>();
  const refs = scanned.refs.filter((ref) => !own.has(ref.name));
  const rowsById = new Map<string, BindingRow>();
  const boundRefs = refs.map((ref) => {
    const { name, choiceKey, hasQuotedPart, start, end } = ref;
    const selection = selections.find(
      ({ from, to }) => from === start && to === end,
    );
    const id = JSON.stringify([choiceKey, selection?.tableKey]);
    let row = rowsById.get(id);
    if (!row) {
      const wanted = name.replace(PUBLIC_SCHEMA, "");
      const candidates = tables.filter((table) =>
        table.sqlNames.some(
          (candidate) =>
            (hasQuotedPart ? candidate : candidate.toLowerCase()) === wanted,
        ),
      );
      const base = {
        id,
        name: choiceKey,
        candidates,
        selectedInEditor: selection !== undefined,
      };
      const chosenKey = selection ? selection.tableKey : choices[choiceKey];
      const chosen = tables.find((table) => table.key === chosenKey);
      if (chosen) {
        row = { ...base, status: "chosen", table: chosen };
      } else if (!selection && !catalogueComplete) {
        row = { ...base, status: "needs-choice", table: null };
      } else if (!selection && candidates.length === 1) {
        row = { ...base, status: "matched", table: candidates[0] };
      } else {
        row = {
          ...base,
          status:
            !selection && candidates.length > 1 ? "ambiguous" : "unmatched",
          table: null,
        };
      }
      rowsById.set(id, row);
    }
    return { ref, table: row.table };
  });

  const rows = [...rowsById.values()];
  if (mentions.length > 0) {
    return { rows, blocker: "pending-mention", request: null };
  }
  if (unsupportedSource) {
    return { rows, blocker: "unsupported-source", request: null };
  }
  if (rows.length === 0) {
    return { rows, blocker: "no-table", request: null };
  }

  // The Gateway adds only one SQL input edge per FileObjectId.
  const argumentsByFile = new Map<string, EvaluateArgument>();
  let query = "";
  let cursor = 0;
  for (const { ref, table } of boundRefs) {
    if (table === null) return { rows, blocker: null, request: null };
    const fileId = table.fileObjectId.toLowerCase();
    const previous = argumentsByFile.get(fileId);
    if (
      previous &&
      (previous.datasetId.toLowerCase() !== table.datasetId.toLowerCase() ||
        previous.databaseConnectionId?.toLowerCase() !==
          table.databaseConnectionId?.toLowerCase())
    ) {
      return { rows, blocker: "conflicting-file", request: null };
    }

    const argName = previous?.argName ?? `arg${argumentsByFile.size + 1}`;
    if (!previous) {
      argumentsByFile.set(fileId, {
        argName,
        datasetId: table.datasetId,
        fileObjectId: table.fileObjectId,
        ...(table.databaseConnectionId
          ? { databaseConnectionId: table.databaseConnectionId }
          : {}),
      });
    }
    const alias = ref.hasAlias ? "" : ` AS ${ref.lastPart}`;
    query += `${sql.slice(cursor, ref.start)}{{${argName}}}${alias}`;
    cursor = ref.end;
  }
  query += sql.slice(cursor);

  return {
    rows,
    blocker: null,
    request: { query, arguments: [...argumentsByFile.values()] },
  };
}

export type LimitWarning = "set-operation" | "select-star";

const PUBLIC_SCHEMA = /^public\./;

/** Words that change data or schema: never part of a read-only query. */
const MODIFYING = new Set([
  "insert",
  "update",
  "delete",
  "merge",
  "truncate",
  "drop",
  "alter",
  "create",
  "grant",
  "revoke",
]);

/** Index just past the bracket group that opens at `start`, or -1. */
function closeOf(tokens: Token[], start: number): number {
  let depth = 0;
  for (let i = start; i < tokens.length; i += 1) {
    if (isPunctuation(tokens[i], "(")) depth += 1;
    else if (isPunctuation(tokens[i], ")")) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/**
 * The names a leading WITH clause defines, when the statement after it is a
 * SELECT; null when the query does not start with WITH or is not that shape.
 */
export function withNames(tokens: Token[]): Set<string> | null {
  if (!isWord(tokens[0], "with")) return null;
  const names = new Set<string>();
  let i = isWord(tokens[1], "recursive") ? 2 : 1;
  for (;;) {
    const name = tokens[i];
    if (!isIdentifier(name)) return null;
    names.add(namePart(name));
    i += 1;
    if (isPunctuation(tokens[i], "(")) {
      i = closeOf(tokens, i);
      if (i < 0) return null;
    }
    if (!isWord(tokens[i], "as")) return null;
    i += 1;
    if (isWord(tokens[i], "not")) i += 1;
    if (isWord(tokens[i], "materialized")) i += 1;
    if (!isPunctuation(tokens[i], "(")) return null;
    i = closeOf(tokens, i);
    if (i < 0) return null;
    if (isPunctuation(tokens[i], ",")) {
      i += 1;
      continue;
    }
    return isWord(tokens[i], "select") ||
      (isPunctuation(tokens[i], "(") && isWord(tokens[i + 1], "select"))
      ? names
      : null;
  }
}

export function findLimitIssues(sql: string): {
  blocked: boolean;
  warnings: LimitWarning[];
} {
  const tokens = tokenize(sql);
  const warnings = new Set<LimitWarning>();
  const [first, second] = tokens;
  let blocked =
    first !== undefined &&
    !isWord(first, "select") &&
    !(isPunctuation(first, "(") && isWord(second, "select")) &&
    withNames(tokens) === null;

  tokens.forEach((token, index) => {
    const before = tokens[index - 1];
    if (
      isWord(token, "into") ||
      // A nested WITH clause; "WITH TIME ZONE" and "WITH ORDINALITY" are fine.
      (isWord(token, "with") && isPunctuation(before, "(")) ||
      (token.kind === "word" && MODIFYING.has(token.value.toLowerCase())) ||
      (isPunctuation(token, ";") && index < tokens.length - 1)
    ) {
      blocked = true;
    }
    if (
      (isWord(token, "union") && !isWord(tokens[index + 1], "all")) ||
      isWord(token, "intersect") ||
      isWord(token, "except")
    ) {
      warnings.add("set-operation");
    }
    if (
      isPunctuation(token, "*") &&
      (isWord(before, "select") ||
        isWord(before, "distinct") ||
        isPunctuation(before, ",") ||
        isPunctuation(before, "."))
    ) {
      warnings.add("select-star");
    }
  });
  return { blocked, warnings: [...warnings] };
}

const editDistance = (a: string, b: string): number => {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return row[b.length];
};

/**
 * The one table of the selection a small typo away from `name`, if any. With
 * the columns the SQL uses from it, a table known to lack one of them does
 * not count.
 */
export function closeTableMatch(
  name: string,
  tables: readonly QueryableTable[],
  uses?: readonly ColumnUse[],
): QueryableTable | undefined {
  const wanted = name
    .replace(PUBLIC_SCHEMA, "")
    .replace(/"/g, "")
    .toLowerCase();
  const limit = Math.min(2, Math.floor(wanted.length / 3));
  if (limit === 0) return undefined;
  let best: QueryableTable | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  let tie = false;
  for (const table of tables) {
    if (uses && tableFit(table, uses)?.fits === false) continue;
    const distance = Math.min(
      ...table.sqlNames.map((candidate) =>
        editDistance(wanted, candidate.toLowerCase()),
      ),
    );
    if (distance < bestDistance) {
      best = table;
      bestDistance = distance;
      tie = false;
    } else if (distance === bestDistance && table.key !== best?.key) {
      tie = true;
    }
  }
  // Distance 0 is a quoted name that differs only in case.
  return bestDistance <= limit && !tie ? best : undefined;
}

function isPunctuation(token: Token | undefined, value: string): boolean {
  return token?.kind === "punct" && token.value === value;
}
