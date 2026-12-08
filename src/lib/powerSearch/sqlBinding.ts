import type { QueryableTable } from "./tables";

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
    let hasAlias = false;
    if (isWord(tokens[i], "as") && isIdentifier(tokens[i + 1])) {
      hasAlias = true;
      i += 2;
    } else if (isIdentifier(tokens[i])) {
      hasAlias = true;
      i += 1;
    }
    if (isWord(tokens[i], "tablesample")) unsupportedSource = true;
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
      hasAlias,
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
        scopes[scopes.length - 1] = "from";
        expectSource = true;
      } else if (
        token.kind === "word" &&
        FROM_END_WORDS.includes(token.value.toLowerCase())
      ) {
        scopes[scopes.length - 1] = "query";
      } else if (scopes.at(-1) === "from") {
        expectSource = isWord(token, "join") || isPunctuation(token, ",");
      }
    }
  }
  return {
    refs: refs.filter((ref) => !defined.has(ref.name)),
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

export interface TableBinding {
  rows: BindingRow[];
  pendingMention: boolean;
  unsupportedSource: boolean;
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
  {
    autocompleteTables = tables,
    catalogueComplete = true,
  }: {
    autocompleteTables?: readonly QueryableTable[];
    catalogueComplete?: boolean;
  } = {},
): TableBinding {
  const { refs, mentions, unsupportedSource } = scanTables(sql);
  const rowsById = new Map<string, BindingRow>();
  const boundRefs = refs.map((ref) => {
    const { name, choiceKey, hasQuotedPart, start, end } = ref;
    const selection = selections.find(
      ({ from, to }) => from === start && to === end,
    );
    const id = JSON.stringify([choiceKey, selection?.tableKey]);
    let row = rowsById.get(id);
    if (!row) {
      const candidates = tables.filter((table) =>
        table.sqlNames.some(
          (candidate) =>
            (hasQuotedPart ? candidate : candidate.toLowerCase()) === name,
        ),
      );
      const base = {
        id,
        name: choiceKey,
        candidates,
        selectedInEditor: selection !== undefined,
      };
      const chosen = selection
        ? autocompleteTables.find((table) => table.key === selection.tableKey)
        : tables.find((table) => table.key === choices[choiceKey]);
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
  const pendingMention = mentions.length > 0;
  const unavailable = {
    rows,
    pendingMention,
    unsupportedSource,
    conflictingFile: false,
    request: null,
  };
  if (pendingMention || unsupportedSource || rows.length === 0) {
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
