import {
  findTableReferences,
  type TableReference,
  type Token,
  tokenize,
  withNames,
} from "./sqlBinding";

export { tableFit } from "./tables";

/** A column the SQL reads from one table reference. */
export interface ColumnUse {
  /** As written; a quoted name without its quotes. */
  name: string;
  quoted: boolean;
  /** Offsets of the column token, quotes included. */
  start: number;
  end: number;
}

const isName = (token: Token | undefined) =>
  token?.kind === "word" || token?.kind === "quoted";

const isPunctuation = (token: Token | undefined, value: string) =>
  token?.kind === "punct" && token.value === value;

const isWord = (token: Token | undefined, value: string) =>
  token?.kind === "word" && token.value.toLowerCase() === value;

const fold = (token: Token) =>
  token.kind === "quoted" ? token.value : token.value.toLowerCase();

/** What a column of this reference is qualified by: its alias or last name. */
const qualifierOf = (ref: TableReference) =>
  ref.alias ?? fold(tokenize(ref.lastPart)[0]);

/** Words that are never an unprefixed column. */
const KEYWORDS = new Set(
  `select from where and or not in is null true false unknown like ilike
  similar escape between symmetric case when then else end as on using join
  inner left right full outer cross natural lateral group by order having
  limit offset fetch next first last only nulls asc desc distinct all any
  some exists union except intersect with recursive materialized over
  partition window rows range groups row current preceding following
  unbounded exclude ties filter within qualify interval zone at to for array
  cast extract collate ordinality tablesample values year years month months
  day days hour hours minute minutes second seconds millisecond microsecond
  week quarter decade century millennium epoch dow doy isodow isoyear
  timezone current_date current_time current_timestamp localtime
  localtimestamp`.split(/\s+/),
);

/** Index of the `(` that the `)` at `close` closes, or -1. */
function openingBracket(tokens: Token[], close: number) {
  let depth = 0;
  for (let i = close; i >= 0; i -= 1) {
    if (isPunctuation(tokens[i], ")")) depth += 1;
    else if (isPunctuation(tokens[i], "(") && --depth === 0) return i;
  }
  return -1;
}

/**
 * Whether the token at `i` can end a value: a name, a literal, a closing
 * bracket or CASE's END. A name right after one is an alias written without
 * AS (`AVG(t) avg_t`) or the second word of a type (`double precision`), not
 * a column. The bracket of `DISTINCT ON (…)` ends no value.
 */
function endsValue(tokens: Token[], i: number) {
  const token = tokens[i];
  if (token === undefined) return false;
  if (token.kind === "quoted") return true;
  if (token.kind === "word") {
    const word = token.value.toLowerCase();
    return word === "end" || !KEYWORDS.has(word);
  }
  if (token.value === ")") {
    const open = openingBracket(tokens, i);
    return !(
      isWord(tokens[open - 1], "on") && isWord(tokens[open - 2], "distinct")
    );
  }
  return token.value === "]" || token.value === "'" || /\d/.test(token.value);
}

/** Type names that are also common column names, such as `time`. */
const TYPE_WORDS = new Set(["date", "time", "timestamp", "timestamptz"]);

const isTypeWord = (tokens: Token[], i: number) =>
  TYPE_WORDS.has(tokens[i].value.toLowerCase()) &&
  (tokens[i + 1]?.value === "'" ||
    ["with", "without"].some((word) => isWord(tokens[i + 1], word)) ||
    ["with", "without", "at"].some((word) => isWord(tokens[i - 1], word)));

interface Level {
  parent: number;
  depth: number;
}

/**
 * The query level of each token: a bracket that starts with SELECT opens a
 * level inside the current one. `nested` marks tokens inside another bracket
 * of their level, such as a function call; `closesQuery` the brackets that
 * close a level.
 */
function queryLevels(tokens: Token[]) {
  const levels: Level[] = [{ parent: -1, depth: 0 }];
  const levelOf: number[] = [];
  const nested: boolean[] = [];
  const closesQuery = new Set<number>();
  const brackets: boolean[] = [];
  let current = 0;
  tokens.forEach((token, i) => {
    levelOf[i] = current;
    nested[i] = brackets.at(-1) === false;
    if (isPunctuation(token, "(")) {
      const query = isWord(tokens[i + 1], "select");
      brackets.push(query);
      if (query) {
        levels.push({ parent: current, depth: levels[current].depth + 1 });
        current = levels.length - 1;
      }
    } else if (isPunctuation(token, ")") && brackets.pop()) {
      current = levels[current].parent;
      levelOf[i] = current;
      closesQuery.add(i);
    }
  });
  return { levels, levelOf, nested, closesQuery };
}

/** Token indexes of each reference's name and alias. */
function referenceTokens(tokens: Token[], refs: TableReference[]) {
  const covered = new Set<number>();
  for (const ref of refs) {
    let i = tokens.findIndex((token) => token.start === ref.start);
    if (i < 0) continue;
    while (tokens[i] && tokens[i].end <= ref.end) covered.add(i++);
    if (ref.alias === null) continue;
    if (isWord(tokens[i], "as")) i += 1;
    covered.add(i);
  }
  return covered;
}

/** Tokens, references and the qualifier resolver shared by the exports. */
function analyze(sql: string) {
  const tokens = tokenize(sql);
  const refs = findTableReferences(sql);
  const own = withNames(tokens) ?? new Set<string>();
  const { levels, levelOf, nested, closesQuery } = queryLevels(tokens);
  const covered = referenceTokens(tokens, refs);
  const candidates = refs.map((ref, index) => ({
    index,
    ref,
    qualifier: qualifierOf(ref),
    level: levelOf[tokens.findIndex((token) => token.start === ref.start)],
  }));

  const resolve = (qualifier: string, level: number, at: number) => {
    const named = candidates.filter((c) => c.qualifier === qualifier);
    const nearest = (list: typeof named) =>
      list.reduce<(typeof named)[number] | undefined>(
        (best, c) =>
          best === undefined ||
          Math.abs(c.ref.start - at) < Math.abs(best.ref.start - at)
            ? c
            : best,
        undefined,
      );
    for (let l = level; l >= 0; l = levels[l].parent) {
      const found = nearest(named.filter((c) => c.level === l));
      if (found) return found;
    }
    const outermost = Math.min(...named.map((c) => levels[c.level].depth));
    return nearest(named.filter((c) => levels[c.level].depth === outermost));
  };
  return { tokens, refs, own, levelOf, nested, closesQuery, covered, resolve };
}

/**
 * The reference a qualifier as written (`m` in `m.time`, or `"M"`) means
 * at offset `at`, by the same rules as `findColumnUses`; its index in
 * `findTableReferences(sql)`, or undefined.
 */
export function referenceForQualifier(
  sql: string,
  qualifier: string,
  at: number,
): number | undefined {
  const [written] = tokenize(qualifier);
  if (written === undefined) return undefined;
  const { tokens, own, levelOf, resolve } = analyze(sql);
  const before = tokens.findLastIndex((token) => token.start < at);
  const found = resolve(fold(written), before < 0 ? 0 : levelOf[before], at);
  return found && !own.has(found.ref.name) ? found.index : undefined;
}

/**
 * The columns the SQL reads, keyed by the index of their table reference in
 * `findTableReferences(sql)`. A qualified column belongs to the reference
 * with that alias, or that last name when it has none, nearest in the same
 * query level, else in the innermost level around it. An unprefixed column
 * belongs to the only table of a statement that reads one. A reference no
 * column belongs to has no entry; nor has a name a WITH clause defines.
 */
export function findColumnUses(sql: string): Map<number, ColumnUse[]> {
  const { tokens, refs, own, levelOf, nested, closesQuery, covered, resolve } =
    analyze(sql);

  const outputAliases = new Set(
    tokens
      .filter(
        (token, i) =>
          isName(token) &&
          (isWord(tokens[i - 1], "as") || endsValue(tokens, i - 1)) &&
          !isPunctuation(tokens[i - 1], ".") &&
          !nested[i] &&
          !covered.has(i),
      )
      .map(fold),
  );
  const onlyTable =
    refs.length === 1 &&
    !own.has(refs[0].name) &&
    !tokens.some((token) => token.kind === "mention");
  const isUnprefixedColumn = (i: number) => {
    const token = tokens[i];
    const before = tokens[i - 1];
    return (
      !covered.has(i) &&
      !(token.kind === "word" && KEYWORDS.has(token.value.toLowerCase())) &&
      !(token.kind === "word" && isTypeWord(tokens, i)) &&
      !isPunctuation(tokens[i + 1], "(") &&
      !isWord(before, "as") &&
      !endsValue(tokens, i - 1) &&
      !(isPunctuation(before, ":") && isPunctuation(tokens[i - 2], ":")) &&
      !(
        before?.kind === "punct" &&
        /\d/.test(before.value) &&
        before.end === token.start
      ) &&
      !closesQuery.has(i - 1) &&
      !own.has(fold(token)) &&
      !outputAliases.has(fold(token))
    );
  };

  const uses = new Map<number, ColumnUse[]>();
  const add = (index: number, column: Token) => {
    const list = uses.get(index) ?? [];
    list.push({
      name: column.value,
      quoted: column.kind === "quoted",
      start: column.start,
      end: column.end,
    });
    uses.set(index, list);
  };

  for (let i = 0; i < tokens.length; i += 1) {
    if (!isName(tokens[i]) || isPunctuation(tokens[i - 1], ".")) continue;
    let last = i;
    while (isPunctuation(tokens[last + 1], ".") && isName(tokens[last + 2])) {
      last += 2;
    }
    if (last === i) {
      if (onlyTable && isUnprefixedColumn(i)) add(0, tokens[i]);
      continue;
    }
    if (isPunctuation(tokens[last + 1], "(") || covered.has(i)) continue;
    const column = tokens[last];
    const found = resolve(fold(tokens[last - 2]), levelOf[i], column.start);
    if (found && !own.has(found.ref.name)) add(found.index, column);
  }
  return uses;
}
