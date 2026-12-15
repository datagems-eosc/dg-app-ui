import {
  autocompletion,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { invertedEffects, isolateHistory } from "@codemirror/commands";
import {
  type ChangeDesc,
  EditorState,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  findTableMention,
  type SqlTableSelection,
} from "@/lib/powerSearch/sqlBinding";

export interface SqlTableOption {
  label: string;
  datasetName: string;
  identifier: string;
  tableKey: string;
  /** Column names from the profile; null when unknown. */
  columns: readonly string[] | null;
}

function mapSelections(
  selections: readonly SqlTableSelection[],
  changes: ChangeDesc,
): readonly SqlTableSelection[] {
  if (changes.empty || selections.length === 0) return selections;
  return selections.flatMap((selection) => {
    let edited = false;
    changes.iterChangedRanges((from, to) => {
      if (from < selection.to && to > selection.from) edited = true;
    });
    if (edited) return [];
    return [
      {
        from: changes.mapPos(selection.from, 1),
        to: changes.mapPos(selection.to, -1),
        tableKey: selection.tableKey,
      },
    ];
  });
}

const replaceSelections = StateEffect.define<readonly SqlTableSelection[]>({
  map: mapSelections,
});

export const clearTableSelections = replaceSelections.of([]);

export const tableSelections = StateField.define<readonly SqlTableSelection[]>({
  create: () => [],
  update(selections, tr) {
    const replacement = tr.effects.findLast((effect) =>
      effect.is(replaceSelections),
    );
    return replacement?.value ?? mapSelections(selections, tr.changes);
  },
});

export const sqlTableSelections = [
  tableSelections,
  invertedEffects.of((tr) => {
    const before = tr.startState.field(tableSelections);
    const after = tr.state.field(tableSelections);
    return before !== after ? [replaceSelections.of(before)] : [];
  }),
];

export function selectSqlTable(
  view: EditorView,
  from: number,
  to: number,
  identifier: string,
  tableKey: string,
) {
  const end = from + identifier.length;
  const replaced = view.state.changes({ from, to, insert: identifier });
  const remaining = mapSelections(view.state.field(tableSelections), replaced);
  view.dispatch({
    changes: replaced,
    selection: { anchor: end },
    effects: replaceSelections.of([...remaining, { from, to: end, tableKey }]),
    annotations: [
      Transaction.userEvent.of("input.complete"),
      isolateHistory.of("full"),
    ],
  });
}

/** The `@` table list after FROM or JOIN; `before` sources are asked first. */
export function sqlTableAutocomplete(
  tables: readonly SqlTableOption[],
  before: readonly CompletionSource[] = [],
) {
  if (tables.length === 0) return [];
  return [
    EditorState.phrases.of({ Completions: "Suggestions" }),
    autocompletion({
      activateOnTypingDelay: 0,
      interactionDelay: 0,
      aboveCursor: true,
      icons: false,
      override: [
        ...before,
        ({ state, pos }) => {
          if (state.readOnly || !state.selection.main.empty) return null;
          const mention = findTableMention(state.doc.toString(), pos);
          if (!mention) return null;
          return {
            from: mention.start + 1,
            to: mention.end,
            validFor: (_text, from, to, current) => {
              const next = findTableMention(
                current.doc.toString(),
                current.selection.main.head,
              );
              return next?.start === from - 1 && next.end === to;
            },
            options: tables.map((table) => ({
              label: table.label,
              detail: table.datasetName,
              apply(view, _completion, from, to) {
                selectSqlTable(
                  view,
                  from - 1,
                  to,
                  table.identifier,
                  table.tableKey,
                );
              },
            })),
          };
        },
      ],
    }),
  ];
}
