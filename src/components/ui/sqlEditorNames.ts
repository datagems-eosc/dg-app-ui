import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  startCompletion,
} from "@codemirror/autocomplete";
import { PostgreSQL, SQLDialect } from "@codemirror/lang-sql";
import {
  type EditorState,
  Facet,
  type Range,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  showTooltip,
  type Tooltip,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import {
  findTableMention,
  findTableReferences,
  tokenize,
  withNames,
} from "@/lib/powerSearch/sqlBinding";
import {
  type ColumnUse,
  findColumnUses,
  referenceForQualifier,
} from "@/lib/powerSearch/sqlColumns";
import { hasColumn, missingColumns } from "@/lib/powerSearch/tables";
import {
  type SqlTableOption,
  selectSqlTable,
  tableSelections,
} from "./sqlTableAutocomplete";

/**
 * PostgreSQL with only reserved and clause words as keywords. The full
 * keyword list colours common column names (`day`, `name`, `value`, `time`)
 * as SQL.
 */
const KEYWORDS =
  "all analyse analyze and any array as asc asymmetric between both by case cast check collate column constraint create cross current_date current_time current_timestamp current_user default desc distinct else end escape except exists extract false fetch filter first following for foreign from full grant group having ilike in inner intersect interval into is join last lateral leading left like limit localtime localtimestamp natural not null nulls offset on only or order outer over partition preceding range recursive references returning right row rows select session_user similar some symmetric table then to trailing true unbounded union unique user using values when where window with within";

export const sqlDialect = SQLDialect.define({
  ...PostgreSQL.spec,
  keywords: KEYWORDS,
  types:
    "bigint bigserial bit bool boolean bytea char character decimal double float float4 float8 int int2 int4 int8 integer json jsonb money numeric precision real serial smallint smallserial text timestamptz uuid varchar varying",
});

export interface SqlEditorNames {
  tables: readonly SqlTableOption[];
  /** The table each table name in the SQL is bound to; null when unbound. */
  bound: Readonly<Record<string, string | null>>;
}

const NO_NAMES: SqlEditorNames = { tables: [], bound: {} };

export const sqlEditorNames = Facet.define<SqlEditorNames, SqlEditorNames>({
  combine: (values) => values.at(-1) ?? NO_NAMES,
});

export type NameMark = {
  from: number;
  to: number;
  /** Position of the table reference in `findTableReferences`. */
  reference: number;
} & (
  | { kind: "table"; table: SqlTableOption | null }
  | { kind: "column"; table: SqlTableOption }
);

/**
 * The tables (bound or not) and the known columns of bound tables in `sql`.
 * Nothing until the table list is known; never a name a WITH clause defines.
 */
export function nameMarks(
  sql: string,
  names: SqlEditorNames,
  selections: readonly { from: number; to: number; tableKey: string }[] = [],
): NameMark[] {
  if (names.tables.length === 0) return [];
  const own = withNames(tokenize(sql)) ?? new Set<string>();
  const byKey = new Map(names.tables.map((table) => [table.tableKey, table]));
  const references = findTableReferences(sql);
  const bound = references.map((reference) => {
    const selected = selections.find(
      ({ from, to }) => from === reference.start && to === reference.end,
    );
    const key = selected?.tableKey ?? names.bound[reference.choiceKey] ?? null;
    return key === null ? null : (byKey.get(key) ?? null);
  });
  const marks: NameMark[] = references.flatMap((reference, index) =>
    own.has(reference.name)
      ? []
      : [
          {
            kind: "table" as const,
            from: reference.start,
            to: reference.end,
            reference: index,
            table: bound[index],
          },
        ],
  );
  for (const [index, uses] of findColumnUses(sql)) {
    const table = bound[index];
    if (!table?.columns) continue;
    for (const use of uses) {
      if (hasColumn(table.columns, use)) {
        marks.push({
          kind: "column",
          from: use.start,
          to: use.end,
          reference: index,
          table,
        });
      }
    }
  }
  return marks.sort((a, b) => a.from - b.from);
}

const markClass = (mark: NameMark) =>
  mark.kind === "column"
    ? "cm-sql-column"
    : mark.table
      ? "cm-sql-table"
      : "cm-sql-table-unbound";

function decorate(state: EditorState, columns = true): DecorationSet {
  const all = nameMarks(
    state.doc.toString(),
    state.facet(sqlEditorNames),
    state.field(tableSelections, false) ?? [],
  );
  const marks = columns ? all : all.filter((mark) => mark.kind === "table");
  const ranges: Range<Decoration>[] = marks
    .filter((mark) => mark.to > mark.from)
    .map((mark) =>
      Decoration.mark({ class: markClass(mark) }).range(mark.from, mark.to),
    );
  return Decoration.set(ranges, true);
}

const decorations = (columns: boolean) =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = decorate(view.state, columns);
      }
      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.startState.facet(sqlEditorNames) !==
            update.state.facet(sqlEditorNames) ||
          update.startState.field(tableSelections, false) !==
            update.state.field(tableSelections, false)
        ) {
          this.decorations = decorate(update.state, columns);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );

/** Tables and, where they can be clicked, columns. */
const nameDecorations = decorations(true);
const tableDecorations = decorations(false);

/** A marked name the user is replacing from the list. */
interface PickTarget {
  from: number;
  to: number;
  /** The name as it was when picked: unchanged, the whole list shows. */
  original: string;
  kind: NameMark["kind"];
  table: SqlTableOption | null;
  /** Columns the SQL uses through this table, for ranking tables. */
  used: readonly ColumnUse[];
}

const setPick = StateEffect.define<PickTarget | null>();

const pickTarget = StateField.define<PickTarget | null>({
  create: () => null,
  update(target, tr) {
    const effect = tr.effects.findLast((item) => item.is(setPick));
    if (effect) return effect.value;
    if (
      !target ||
      tr.isUserEvent("input.complete") ||
      tr.isUserEvent("reset")
    ) {
      return null;
    }
    // Typing past the name (a space, comma or dot) ends the pick.
    let pastName = false;
    tr.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => {
      if (/[^\w$"]/.test(inserted.toString())) pastName = true;
    });
    if (pastName) return null;
    const next = {
      ...target,
      from: tr.changes.mapPos(target.from, -1),
      to: tr.changes.mapPos(target.to, 1),
    };
    const head = tr.state.selection.main.head;
    return head < next.from || head > next.to ? null : next;
  },
});

/**
 * PostgreSQL's reserved words (SQL Key Words appendix), which a column name
 * must be quoted to use. Wider than `KEYWORDS`, which only drives colouring.
 */
const RESERVED = new Set(
  `all analyse analyze and any array as asc asymmetric authorization binary
  both case cast check collate collation column concurrently constraint create
  cross current_catalog current_date current_role current_schema current_time
  current_timestamp current_user default deferrable desc distinct do else end
  except false fetch for foreign freeze from full grant group having ilike in
  initially inner intersect into is isnull join lateral leading left like
  limit localtime localtimestamp natural not notnull null offset on only or
  order outer overlaps placing primary references returning right select
  session_user similar some symmetric system_user table tablesample then to
  trailing true union unique user using variadic verbose when where window
  with`.split(/\s+/),
);

/** A column name as SQL must write it: quoted unless plain lowercase. */
const quoteIdentifier = (name: string) =>
  /^[a-z_][a-z0-9_$]*$/.test(name) && !RESERVED.has(name)
    ? name
    : `"${name.replaceAll('"', '""')}"`;

const FITS = { name: "Has the columns this SQL uses", rank: 0 };
const UNKNOWN = { name: "Columns not known", rank: 1 };
const OTHERS = { name: "Other tables", rank: 2 };

function tableChoices(
  tables: readonly SqlTableOption[],
  used: readonly ColumnUse[],
): Completion[] {
  return tables.map((table) => {
    const missing = missingColumns(table.columns, used);
    const lacks =
      missing && missing.length > 0 ? `lacks ${missing.join(", ")}` : null;
    return {
      label: table.label,
      detail: lacks ? `${table.datasetName} · ${lacks}` : table.datasetName,
      section:
        used.length === 0
          ? undefined
          : missing === null
            ? UNKNOWN
            : lacks
              ? OTHERS
              : FITS,
      boost: lacks ? -1 : 0,
      apply(view, _completion, from, to) {
        selectSqlTable(view, from, to, table.identifier, table.tableKey);
      },
    };
  });
}

function pickSource(context: CompletionContext): CompletionResult | null {
  const target = context.state.field(pickTarget, false);
  if (!target || context.pos < target.from || context.pos > target.to) {
    return null;
  }
  const names = context.state.facet(sqlEditorNames);
  const options =
    target.kind === "table"
      ? tableChoices(names.tables, target.used)
      : (target.table?.columns ?? []).map((column) => ({
          label: column,
          detail: target.table?.label,
          apply: quoteIdentifier(column),
        }));
  if (options.length === 0) return null;
  const unchanged =
    context.state.sliceDoc(target.from, target.to) === target.original;
  return { from: target.from, to: target.to, options, filter: !unchanged };
}

const QUALIFIED = /("(?:[^"]|"")+"|[A-Za-z_][\w$]*)\.([A-Za-z_][\w$]*)?$/;

/** Columns after `table.` or `alias.`, from the table the name is bound to. */
function columnSource(context: CompletionContext): CompletionResult | null {
  const target = context.state.field(pickTarget, false);
  if (target && context.pos >= target.from && context.pos <= target.to) {
    return null;
  }
  const before = context.state.sliceDoc(
    Math.max(0, context.pos - 200),
    context.pos,
  );
  const match = QUALIFIED.exec(before);
  if (!match) return null;
  const [, qualifier, partial = ""] = match;
  const sql = context.state.doc.toString();
  const owner = referenceForQualifier(sql, qualifier, context.pos);
  const table = nameMarks(
    sql,
    context.state.facet(sqlEditorNames),
    context.state.field(tableSelections, false) ?? [],
  ).find((mark) => mark.kind === "table" && mark.reference === owner)?.table;
  if (!table?.columns || table.columns.length === 0) return null;
  return {
    from: context.pos - partial.length,
    options: table.columns.map((column) => ({
      label: column,
      detail: table.label,
      apply: quoteIdentifier(column),
    })),
    validFor: /^[\w$]*$/,
  };
}

/** Completion sources for marked names and columns, before the `@` list. */
export const nameCompletionSources = [pickSource, columnSource];

/** Opens the list for the marked name at `pos`; false when none is there. */
export function pickNameAt(view: EditorView, pos: number): boolean {
  if (view.state.readOnly) return false;
  const sql = view.state.doc.toString();
  const marks = nameMarks(
    sql,
    view.state.facet(sqlEditorNames),
    view.state.field(tableSelections, false) ?? [],
  );
  const mark = marks.find((item) => item.from <= pos && pos <= item.to);
  if (!mark) return false;
  if (
    mark.kind === "table" &&
    view.state.facet(sqlEditorNames).tables.length === 0
  ) {
    return false;
  }
  // The whole name is selected: typing replaces it and filters the list.
  view.dispatch({
    selection: { anchor: mark.from, head: mark.to },
    effects: setPick.of({
      from: mark.from,
      to: mark.to,
      original: sql.slice(mark.from, mark.to),
      kind: mark.kind,
      table: mark.table,
      used: findColumnUses(sql).get(mark.reference) ?? [],
    }),
  });
  startCompletion(view);
  return true;
}

const STRAY_MENTION = "Tables go after FROM or JOIN.";

/** A hint at the cursor when `@` is typed where no table can go. */
const strayMention = StateField.define<Tooltip | null>({
  create: () => null,
  update(tooltip, tr) {
    if (!tr.docChanged) return tr.selection ? null : tooltip;
    let typedAt: number | null = null;
    tr.changes.iterChanges((_fromA, _toA, fromB, _toB, inserted) => {
      if (inserted.toString() === "@") typedAt = fromB;
    });
    if (typedAt === null || !tr.isUserEvent("input.type")) return null;
    const at: number = typedAt;
    const sql = tr.state.doc.toString();
    if (findTableMention(sql, at + 1)) return null;
    // An @ in a string or a comment is text, not a table reference.
    const inText = tokenize(sql, { keepComments: true }).some(
      (token) =>
        (token.kind === "comment" || token.value === "'") &&
        token.start < at &&
        at < token.end,
    );
    if (inText) return null;
    return {
      pos: at + 1,
      above: true,
      create: () => {
        const dom = document.createElement("div");
        dom.className = "cm-sql-hint";
        dom.setAttribute("role", "status");
        dom.textContent = STRAY_MENTION;
        return { dom };
      },
    };
  },
  provide: (field) => showTooltip.from(field),
});

const nameTheme = EditorView.baseTheme({
  ".cm-sql-table": {
    backgroundColor: "var(--color-blue-50)",
    outline: "1px solid var(--color-blue-200)",
    borderRadius: "0.25rem",
  },
  ".cm-sql-table-unbound": {
    backgroundColor: "var(--color-amber-50)",
    outline: "1px dashed var(--color-amber-300)",
    borderRadius: "0.25rem",
  },
  "&:not(.cm-readonly) :is(.cm-sql-table, .cm-sql-table-unbound)": {
    cursor: "pointer",
  },
  ".cm-sql-column": {
    textDecoration: "underline dotted var(--color-blue-300)",
    textUnderlineOffset: "0.2em",
    cursor: "pointer",
  },
  ".cm-tooltip .cm-sql-hint": {
    padding: "0.25rem 0.5rem",
    fontSize: "0.75rem",
    color: "var(--color-slate-850)",
  },
});

const pickOnClick = EditorView.domEventHandlers({
  click(event, view) {
    if (event.button !== 0 || !view.state.selection.main.empty) return false;
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos === null) return false;
    return pickNameAt(view, pos);
  },
});

/** Marks, click-to-change and the stray `@` hint; `editable` adds the last two. */
export function sqlNameExtensions({ editable }: { editable: boolean }) {
  return editable
    ? [nameDecorations, nameTheme, pickTarget, pickOnClick, strayMention]
    : [tableDecorations, nameTheme];
}

/** Ctrl-Space or F2 on a marked name opens its list. */
export function pickAtCursor(view: EditorView): boolean {
  return pickNameAt(view, view.state.selection.main.head);
}
