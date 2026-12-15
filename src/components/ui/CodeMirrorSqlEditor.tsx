"use client";

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { sql } from "@codemirror/lang-sql";
import {
  bracketMatching,
  HighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { Compartment, EditorState, Prec, Transaction } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEffect, useRef } from "react";
import type { SqlTableSelection } from "@/lib/powerSearch/sqlBinding";
import {
  nameCompletionSources,
  pickAtCursor,
  sqlDialect,
  sqlEditorNames,
  sqlNameExtensions,
} from "./sqlEditorNames";
import {
  clearTableSelections,
  type SqlTableOption,
  sqlTableAutocomplete,
  sqlTableSelections,
  tableSelections,
} from "./sqlTableAutocomplete";

export interface SqlEditorProps {
  /** Accessible name of the editor. */
  label: string;
  value: string;
  onChange: (value: string, selections?: readonly SqlTableSelection[]) => void;
  /** Ctrl+Enter (Cmd+Enter on macOS). */
  onSubmit?: () => void;
  describedBy?: string;
  tableOptions?: readonly SqlTableOption[];
  /** The table each table name in the SQL is bound to; null when unbound. */
  bound?: Readonly<Record<string, string | null>>;
  resetVersion?: number;
  /** Shows the SQL coloured and marked, without editing. */
  readOnly?: boolean;
}

const NO_TABLES: readonly SqlTableOption[] = [];
const NOTHING_BOUND: Readonly<Record<string, string | null>> = {};

const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--color-blue-700)", fontWeight: "500" },
  {
    tag: [tags.operatorKeyword, tags.bool, tags.null],
    color: "var(--color-blue-700)",
  },
  {
    tag: [tags.string, tags.special(tags.string)],
    color: "var(--color-emerald-700)",
  },
  { tag: tags.number, color: "var(--color-amber-700)" },
  {
    tag: [tags.lineComment, tags.blockComment],
    color: "var(--color-gray-650)",
    fontStyle: "italic",
  },
  {
    tag: [tags.typeName, tags.standard(tags.name)],
    color: "var(--color-purple-700)",
  },
  { tag: [tags.operator, tags.punctuation], color: "var(--color-slate-600)" },
]);

/** Geist, as `globals.css` sets it; the editor itself is monospace. */
const SANS = "var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif";

const theme = EditorView.theme({
  "&": {
    fontSize: "0.875rem",
    maxHeight: "24rem",
    color: "var(--color-slate-900)",
    backgroundColor: "transparent",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "inherit",
    lineHeight: "1.5rem",
    overflow: "auto",
  },
  ".cm-content": { minHeight: "7rem", padding: "0.5rem 0" },
  // Read only, the whole query shows: nothing scrolls out of keyboard reach.
  "&.cm-readonly": { maxHeight: "none" },
  "&.cm-readonly .cm-content": { minHeight: "0" },
  // Wrapped parts of a long line hang under its start.
  ".cm-line": {
    padding: "0 0.75rem 0 calc(0.75rem + 4ch)",
    textIndent: "-4ch",
  },
  ".cm-tooltip": {
    fontFamily: SANS,
    backgroundColor: "var(--color-white)",
    border: "1px solid var(--color-slate-200)",
    borderRadius: "0.5rem",
    boxShadow: "0 6px 16px -6px var(--color-slate-400)",
  },
  ".cm-tooltip-autocomplete completion-section": {
    padding: "0.375rem 0.75rem 0.25rem",
    fontSize: "0.75rem",
    color: "var(--color-gray-650)",
    borderBottom: "1px solid var(--color-slate-200)",
  },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "var(--color-blue-100)",
    outline: "1px solid var(--color-blue-300)",
  },
  "&.cm-focused .cm-nonmatchingBracket": {
    backgroundColor: "var(--color-red-100)",
  },
  ".cm-tooltip.cm-tooltip-autocomplete": {
    backgroundColor: "var(--color-white)",
    border: "1px solid var(--color-slate-200)",
    borderRadius: "0.5rem",
    boxShadow: "0 6px 16px -6px var(--color-slate-400)",
    overflow: "hidden",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": {
    fontFamily: SANS,
    fontSize: "0.875rem",
    minWidth: "min(12rem, 75vw)",
    maxWidth: "min(22rem, 85vw)",
    maxHeight: "min(14rem, 40vh)",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
    minHeight: "2.75rem",
    padding: "0.375rem 0.75rem",
    lineHeight: "1.25rem",
    whiteSpace: "normal",
    overflowWrap: "anywhere",
  },
  ".cm-tooltip-autocomplete .cm-completionDetail": {
    display: "block",
    marginLeft: "0",
    fontSize: "0.75rem",
    fontStyle: "normal",
    color: "var(--color-gray-650)",
  },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--color-blue-50)",
    color: "var(--color-slate-900)",
  },
  ".cm-tooltip-autocomplete .cm-completionMatchedText": {
    fontWeight: "600",
    textDecoration: "none",
  },
});

const accessibleNameAndDescription = (label: string, describedBy?: string) =>
  EditorView.contentAttributes.of({
    "aria-label": label,
    ...(describedBy ? { "aria-describedby": describedBy } : {}),
  });

/**
 * SQL editor on CodeMirror. Tab leaves the editor rather than indenting, so
 * keyboard users are never trapped in it.
 */
export default function CodeMirrorSqlEditor({
  label,
  value,
  onChange,
  onSubmit,
  describedBy,
  tableOptions = NO_TABLES,
  bound = NOTHING_BOUND,
  resetVersion,
  readOnly = false,
}: SqlEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const settings = useRef(new Compartment());
  const autocompleteSettings = useRef(new Compartment());
  const names = useRef(new Compartment());
  const previousResetVersion = useRef(resetVersion);
  const latest = useRef({ value, onChange, onSubmit });
  latest.current = { value, onChange, onSubmit };

  useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          Prec.highest(
            keymap.of([
              // Ctrl-Space switches input sources on macOS; F2 works there.
              { key: "Ctrl-Space", run: pickAtCursor },
              { key: "F2", run: pickAtCursor },
              {
                key: "Mod-Enter",
                run: () => {
                  const submit = latest.current.onSubmit;
                  if (!submit) return false;
                  submit();
                  return true;
                },
              },
            ]),
          ),
          history(),
          sqlTableSelections,
          keymap.of([...defaultKeymap, ...historyKeymap]),
          sql({ dialect: sqlDialect }),
          syntaxHighlighting(highlight),
          bracketMatching(),
          EditorView.lineWrapping,
          theme,
          EditorView.contentAttributes.of({
            "aria-multiline": "true",
            role: "textbox",
            spellcheck: "false",
            autocorrect: "off",
            autocapitalize: "off",
          }),
          settings.current.of(accessibleNameAndDescription(label, describedBy)),
          names.current.of(sqlEditorNames.of({ tables: tableOptions, bound })),
          sqlNameExtensions({ editable: !readOnly }),
          readOnly
            ? [
                EditorState.readOnly.of(true),
                EditorView.editable.of(false),
                EditorView.editorAttributes.of({ class: "cm-readonly" }),
                EditorView.contentAttributes.of({ "aria-readonly": "true" }),
              ]
            : autocompleteSettings.current.of(
                sqlTableAutocomplete(tableOptions, nameCompletionSources),
              ),
          EditorView.updateListener.of((update) => {
            if (update.transactions.some((tr) => tr.isUserEvent("reset.value")))
              return;
            const before = update.startState.field(tableSelections);
            const after = update.state.field(tableSelections);
            if (!update.docChanged && before === after) return;
            const next = update.state.doc.toString();
            if (next !== latest.current.value || before !== after) {
              latest.current.onChange(next, after);
            }
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const current = editor.state.doc.toString();
    const reset = previousResetVersion.current !== resetVersion;
    previousResetVersion.current = resetVersion;
    if (current !== value || reset) {
      editor.dispatch({
        changes:
          current === value
            ? undefined
            : { from: 0, to: current.length, insert: value },
        effects: clearTableSelections,
        annotations: Transaction.userEvent.of("reset.value"),
      });
    }
  }, [value, resetVersion]);

  useEffect(() => {
    view.current?.dispatch({
      effects: settings.current.reconfigure(
        accessibleNameAndDescription(label, describedBy),
      ),
    });
  }, [label, describedBy]);

  useEffect(() => {
    view.current?.dispatch({
      effects: names.current.reconfigure(
        sqlEditorNames.of({ tables: tableOptions, bound }),
      ),
    });
  }, [tableOptions, bound]);

  // Only a new table list rebuilds the completion: rebuilding it on every
  // edit would drop an open `@` list mid-typing.
  useEffect(() => {
    if (readOnly) return;
    view.current?.dispatch({
      effects: autocompleteSettings.current.reconfigure(
        sqlTableAutocomplete(tableOptions, nameCompletionSources),
      ),
    });
  }, [tableOptions, readOnly]);

  return (
    <div
      ref={host}
      className={`w-full overflow-hidden rounded-lg border font-mono border-slate-200 ${
        readOnly
          ? "bg-slate-75"
          : "bg-white focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500"
      }`}
    />
  );
}
