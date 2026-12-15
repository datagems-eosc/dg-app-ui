import { history, redo, undo } from "@codemirror/commands";
import { EditorState, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { expect, it } from "vitest";
import {
  selectSqlTable,
  sqlTableSelections,
  tableSelections,
} from "./sqlTableAutocomplete";

it("keeps a table choice with the text through edits, undo and redo", () => {
  const prefix = "SELECT * FROM ";
  const view = new EditorView({
    state: EditorState.create({
      doc: `${prefix}@st`,
      extensions: [history(), sqlTableSelections],
    }),
  });
  try {
    selectSqlTable(
      view,
      prefix.length,
      prefix.length + 3,
      '"stations"',
      "adige/stations",
    );
    expect(view.state.doc.toString()).toBe(`${prefix}"stations"`);
    expect(view.state.field(tableSelections)).toEqual([
      {
        from: prefix.length,
        to: prefix.length + 10,
        tableKey: "adige/stations",
      },
    ]);
    view.dispatch({
      changes: { from: 0, insert: "-- test\n" },
      annotations: Transaction.userEvent.of("input.paste"),
    });
    expect(view.state.field(tableSelections)[0].from).toBe(prefix.length + 8);
    view.dispatch({
      changes: {
        from: prefix.length + 10,
        to: prefix.length + 11,
        insert: "x",
      },
    });
    expect(view.state.field(tableSelections)).toEqual([]);
    undo(view);
    expect(view.state.field(tableSelections)[0].tableKey).toBe(
      "adige/stations",
    );
    undo(view);
    expect(view.state.field(tableSelections)[0].from).toBe(prefix.length);
    undo(view);
    expect(view.state.doc.toString()).toBe(`${prefix}@st`);
    expect(view.state.field(tableSelections)).toEqual([]);
    redo(view);
    expect(view.state.field(tableSelections)[0].tableKey).toBe(
      "adige/stations",
    );
  } finally {
    view.destroy();
  }
});
