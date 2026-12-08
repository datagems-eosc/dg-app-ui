import type { QueryableTable } from "./tables";

export interface TableReference {
  /** Lower-cased, unquoted, dot-joined name, e.g. `public.tmean`. */
  name: string;
  /** The last part as written, e.g. `tmean` or `"Stations"`. */
  lastPart: string;
  start: number;
  end: number;
  hasAlias: boolean;
}

type Token = {
  kind: "word" | "quoted" | "punct" | "mention";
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

function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < sql.length) {
    const char = sql[i];
    if (/\s/.test(char)) {
      i += 1;
    } else if (sql.startsWith("--", i)) {
      const next = sql.indexOf("\n", i);
      i = next === -1 ? sql.length : next;
    } else if (sql.startsWith("/*", i)) {
      i = blockCommentEnd(sql, i);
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

const CLAUSE_WORDS = new Set([
  "where",
  "group",
  "order",
  "having",
  "limit",
  "offset",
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
  "lateral",
  "union",
  "intersect",
  "except",
  "window",
  "fetch",
  "for",
  "select",
  "from",
]);

const isWord = (token: Token | undefined, value: string) =>
  token?.kind === "word" && token.value.toLowerCase() === value;

const isIdentifier = (token: Token | undefined) =>
  token?.kind === "quoted" ||
  (token?.kind === "word" && !CLAUSE_WORDS.has(token.value.toLowerCase()));

const namePart = (token: Token) =>
  token.kind === "quoted" ? token.value : token.value.toLowerCase();

/** The names a leading WITH clause defines, which are not tables. */
function withNames(tokens: Token[]): Set<string> {
  const names = new Set<string>();
  if (!isWord(tokens[0], "with")) return names;
  let depth = 0;
  let expectName = true;
  for (let i = 1; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.value === "(") depth += 1;
    else if (token.value === ")") depth -= 1;
    else if (depth === 0) {
      if (isWord(token, "select")) break;
      if (expectName && isWord(token, "recursive")) continue;
      if (expectName && isIdentifier(token)) names.add(namePart(token));
      expectName = token.value === ",";
    }
  }
  return names;
}

/**
 * The tables a single SELECT reads, in order: each qualified name directly
 * after FROM (and after each comma of a FROM list) or JOIN, except names a
 * WITH clause defines. Strings and comments are skipped.
 */
function scanTables(sql: string) {
  const tokens = tokenize(sql);
  const refs: TableReference[] = [];
  const mentions: Token[] = [];
  const defined = withNames(tokens);

  const readTable = (index: number): number => {
    const first = tokens[index];
    if (first?.kind === "mention") {
      mentions.push(first);
      return index + 1;
    }
    if (!isIdentifier(first)) return index;
    const parts = [first];
    let i = index + 1;
    while (tokens[i]?.value === "." && isIdentifier(tokens[i + 1])) {
      parts.push(tokens[i + 1]);
      i += 2;
    }
    const last = parts[parts.length - 1];
    let hasAlias = false;
    if (isWord(tokens[i], "as") && isIdentifier(tokens[i + 1])) {
      hasAlias = true;
      i += 2;
    } else if (isIdentifier(tokens[i])) {
      hasAlias = true;
      i += 1;
    }
    refs.push({
      name: parts.map(namePart).join("."),
      lastPart: sql.slice(last.start, last.end),
      start: first.start,
      end: last.end,
      hasAlias,
    });
    return i;
  };

  // One entry per open parenthesis: true when it opens a subquery, where FROM
  // names tables; false for a call such as EXTRACT(YEAR FROM d).
  const parens: boolean[] = [];
  const inQuery = () => parens.length === 0 || parens[parens.length - 1];

  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i].value === "(") {
      parens.push(isWord(tokens[i + 1], "select"));
    } else if (tokens[i].value === ")") {
      parens.pop();
    } else if (inQuery() && isWord(tokens[i], "join")) {
      i = readTable(i + 1) - 1;
    } else if (inQuery() && isWord(tokens[i], "from")) {
      let next = readTable(i + 1);
      while (tokens[next]?.value === ",") next = readTable(next + 1);
      i = next - 1;
    }
  }
  return { refs: refs.filter((ref) => !defined.has(ref.name)), mentions };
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
      status: "ambiguous" | "unmatched";
      table: null;
      candidates: QueryableTable[];
    }
);

export interface TableBinding {
  rows: BindingRow[];
  pendingMention: boolean;
  conflictingFile: boolean;
  request: EvaluateRequest | null;
}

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
  autocompleteTables: readonly QueryableTable[] = tables,
): TableBinding {
  const { refs, mentions } = scanTables(sql);
  const rowsById = new Map<string, BindingRow>();
  const boundRefs = refs.map((ref) => {
    const { name, start, end } = ref;
    const selection = selections.find(
      ({ from, to }) => from === start && to === end,
    );
    const id = JSON.stringify([name, selection?.tableKey]);
    let row = rowsById.get(id);
    if (!row) {
      const candidates = tables.filter((table) =>
        table.sqlNames.includes(name),
      );
      const base = {
        id,
        name,
        candidates,
        selectedInEditor: selection !== undefined,
      };
      const chosen = selection
        ? autocompleteTables.find((table) => table.key === selection.tableKey)
        : tables.find((table) => table.key === choices[name]);
      if (chosen) {
        row = { ...base, status: "chosen", table: chosen };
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
  const pendingMention = mentions.length > 0;
  const unavailable = {
    rows,
    pendingMention,
    conflictingFile: false,
    request: null,
  };
  if (pendingMention || rows.length === 0) {
    return unavailable;
  }

  // The Gateway adds only one SQL input edge per FileObjectId.
  const argumentsByFile = new Map<string, EvaluateArgument>();
  let query = "";
  let cursor = 0;
  for (const { ref, table } of boundRefs) {
    if (table === null) return unavailable;
    const fileId = table.fileObjectId.toLowerCase();
    const previous = argumentsByFile.get(fileId);
    if (
      previous &&
      (previous.datasetId.toLowerCase() !== table.datasetId.toLowerCase() ||
        previous.databaseConnectionId?.toLowerCase() !==
          table.databaseConnectionId?.toLowerCase())
    ) {
      return { ...unavailable, conflictingFile: true };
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
    ...unavailable,
    request: { query, arguments: [...argumentsByFile.values()] },
  };
}

export type LimitIssue =
  | "not-select"
  | "select-into"
  | "several-statements"
  | "with"
  | "set-operation"
  | "subquery";

function isPunctuation(token: Token | undefined, value: string): boolean {
  return token?.kind === "punct" && token.value === value;
}

function withSelect(tokens: Token[]): boolean {
  let depth = 0;
  let insideDefinition = false;
  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (isPunctuation(token, "(")) {
      if (depth === 0) {
        const previous = tokens[index - 1];
        insideDefinition =
          isWord(previous, "as") || isWord(previous, "materialized");
        const first = tokens[index + 1];
        if (
          insideDefinition &&
          ["insert", "update", "delete", "merge"].some((word) =>
            isWord(first, word),
          )
        ) {
          return false;
        }
      }
      depth += 1;
    } else if (isPunctuation(token, ")")) {
      depth -= 1;
      if (depth === 0 && insideDefinition) {
        const next = tokens[index + 1];
        if (!isPunctuation(next, ",")) return isWord(next, "select");
      }
    }
  }
  return false;
}

export function findLimitIssues(sql: string): LimitIssue[] {
  const tokens = tokenize(sql);
  const issues = new Set<LimitIssue>();
  const first = tokens[0];
  if (isWord(first, "with")) {
    issues.add("with");
    if (!withSelect(tokens)) issues.add("not-select");
  } else if (first && !isWord(first, "select")) {
    issues.add("not-select");
  }

  tokens.forEach((token, index) => {
    if (isPunctuation(token, ";") && index < tokens.length - 1) {
      issues.add("several-statements");
    }
    if (isWord(token, "into")) issues.add("select-into");
    if (["union", "intersect", "except"].some((word) => isWord(token, word))) {
      issues.add("set-operation");
    }
    if (isPunctuation(token, "(") && isWord(tokens[index + 1], "select")) {
      issues.add("subquery");
    }
  });
  return [...issues];
}
