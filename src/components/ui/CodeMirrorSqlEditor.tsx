"use client";

import { startCompletion } from "@codemirror/autocomplete";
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
import {
  findTableMention,
  type SqlTableSelection,
} from "@/lib/powerSearch/sqlBinding";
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
  resetVersion?: number;
  /** Bumped to open the table list at the cursor, as typing @ does. */
  insertTableVersion?: number;
  /** Called after an insert request: false when no table can go at the cursor. */
  onInsertTable?: (inserted: boolean) => void;
}

const NO_TABLES: readonly SqlTableOption[] = [];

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
  ".cm-line": { padding: "0 0.75rem" },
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
    fontFamily: "var(--font-sans)",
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
  resetVersion,
  insertTableVersion,
  onInsertTable,
}: SqlEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const settings = useRef(new Compartment());
  const autocompleteSettings = useRef(new Compartment());
  const previousResetVersion = useRef(resetVersion);
  const latest = useRef({ value, onChange, onSubmit, onInsertTable });
  latest.current = { value, onChange, onSubmit, onInsertTable };
  const previousInsertVersion = useRef(insertTableVersion);

  useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          Prec.highest(
            keymap.of([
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
          sql(),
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
          autocompleteSettings.current.of(sqlTableAutocomplete(tableOptions)),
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
    const editor = view.current;
    if (!editor || previousInsertVersion.current === insertTableVersion) return;
    previousInsertVersion.current = insertTableVersion;
    const at = editor.state.selection.main.head;
    editor.focus();
    editor.dispatch({
      changes: { from: at, insert: "@" },
      selection: { anchor: at + 1 },
      userEvent: "input.type",
    });
    const fits =
      findTableMention(editor.state.doc.toString(), at + 1) !== undefined;
    if (fits) startCompletion(editor);
    else {
      // No table can go here: take the @ back out.
      editor.dispatch({
        changes: { from: at, to: at + 1 },
        selection: { anchor: at },
        userEvent: "delete",
      });
    }
    latest.current.onInsertTable?.(fits);
  }, [insertTableVersion]);

  useEffect(() => {
    view.current?.dispatch({
      effects: autocompleteSettings.current.reconfigure(
        sqlTableAutocomplete(tableOptions),
      ),
    });
  }, [tableOptions]);

  return (
    <div
      ref={host}
      className="w-full overflow-hidden rounded-lg border font-mono border-slate-200 bg-white focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500"
    />
  );
}
