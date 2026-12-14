import { currentCompletions, startCompletion } from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CodeMirrorSqlEditor from "./CodeMirrorSqlEditor";
import { pickNameAt } from "./sqlEditorNames";

describe("CodeMirrorSqlEditor", () => {
  it("takes a new value from outside without reporting it as an edit", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CodeMirrorSqlEditor label="SQL" value="SELECT 1" onChange={onChange} />,
    );

    rerender(
      <CodeMirrorSqlEditor
        label="SQL"
        value="SELECT * FROM tmin"
        onChange={onChange}
      />,
    );

    const editor = screen.getByRole("textbox", { name: "SQL" });
    expect(editor).toHaveTextContent("SELECT * FROM tmin");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("submits on Ctrl+Enter without adding a line", () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    render(
      <CodeMirrorSqlEditor
        label="SQL"
        value="SELECT 1"
        onChange={onChange}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.keyDown(screen.getByRole("textbox", { name: "SQL" }), {
      key: "Enter",
      ctrlKey: true,
    });

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  const tables = [
    {
      label: "meteo_tmin",
      datasetName: "Era5land",
      identifier: '"meteo_tmin"',
      tableKey: "d/f",
      columns: null,
    },
  ];

  const named = [
    {
      ...tables[0],
      columns: ["time", "tmin"],
    },
    {
      label: "udemy.csv",
      datasetName: "Udemy",
      identifier: '"udemy.csv"',
      tableKey: "u/f",
      columns: ["course"],
    },
  ];

  const viewOf = () => {
    const view = EditorView.findFromDOM(
      screen.getByRole("textbox", { name: "SQL" }),
    );
    if (!view) throw new Error("no editor");
    return view;
  };

  it("marks bound tables, unbound tables and known columns", () => {
    const { container } = render(
      <CodeMirrorSqlEditor
        label="SQL"
        value="SELECT m.tmin FROM meteo_tmin AS m JOIN other AS o ON m.time = o.time"
        onChange={vi.fn()}
        tableOptions={named}
        bound={{ meteo_tmin: "d/f", other: null }}
      />,
    );

    const text = (selector: string) =>
      [...container.querySelectorAll(selector)].map((node) => node.textContent);
    expect(text(".cm-sql-table")).toEqual(["meteo_tmin"]);
    expect(text(".cm-sql-table-unbound")).toEqual(["other"]);
    expect(text(".cm-sql-column")).toEqual(["tmin", "time"]);
  });

  it("shows the SQL read-only with the same marks", () => {
    const { container } = render(
      <CodeMirrorSqlEditor
        label="SQL"
        value="SELECT 1 FROM meteo_tmin"
        onChange={vi.fn()}
        tableOptions={named}
        bound={{ meteo_tmin: "d/f" }}
        readOnly
      />,
    );

    expect(screen.getByRole("textbox", { name: "SQL" })).toHaveAttribute(
      "aria-readonly",
      "true",
    );
    expect(viewOf().state.readOnly).toBe(true);
    expect(container.querySelector(".cm-sql-table")).toHaveTextContent(
      "meteo_tmin",
    );
  });

  it("offers the tables with the used columns first when a table name is picked", async () => {
    const sql = "SELECT m.tmin FROM other AS m";
    render(
      <CodeMirrorSqlEditor
        label="SQL"
        value={sql}
        onChange={vi.fn()}
        tableOptions={named}
        bound={{ other: null }}
      />,
    );
    const view = viewOf();

    expect(pickNameAt(view, sql.indexOf("other") + 1)).toBe(true);

    await vi.waitFor(() =>
      expect(currentCompletions(view.state).length).toBeGreaterThan(0),
    );
    const options = currentCompletions(view.state);
    expect(options.map((option) => option.label)).toEqual([
      "meteo_tmin",
      "udemy.csv",
    ]);
    expect(options[1].detail).toBe("Udemy · lacks tmin");
  });

  it("offers a marked column's siblings and replaces the whole name", async () => {
    const sql = "SELECT m.tmin FROM meteo_tmin AS m";
    const onChange = vi.fn();
    render(
      <CodeMirrorSqlEditor
        label="SQL"
        value={sql}
        onChange={onChange}
        tableOptions={named}
        bound={{ meteo_tmin: "d/f" }}
      />,
    );
    const view = viewOf();

    expect(pickNameAt(view, sql.indexOf("tmin") + 2)).toBe(true);
    await vi.waitFor(() =>
      expect(currentCompletions(view.state).map((o) => o.label)).toEqual([
        "time",
        "tmin",
      ]),
    );
    const time = currentCompletions(view.state)[0];
    const { from, to } = view.state.selection.main;
    if (typeof time.apply === "string") {
      view.dispatch({ changes: { from, to, insert: time.apply } });
    }
    expect(onChange).toHaveBeenLastCalledWith(
      "SELECT m.time FROM meteo_tmin AS m",
      expect.anything(),
    );
  });

  it("lists a bound table's columns after its alias and a dot", async () => {
    const sql = "SELECT m. FROM meteo_tmin AS m";
    render(
      <CodeMirrorSqlEditor
        label="SQL"
        value={sql}
        onChange={vi.fn()}
        tableOptions={named}
        bound={{ meteo_tmin: "d/f" }}
      />,
    );
    const view = viewOf();
    view.dispatch({ selection: { anchor: "SELECT m.".length } });
    startCompletion(view);

    await vi.waitFor(() =>
      expect(currentCompletions(view.state).map((o) => o.label)).toEqual([
        "time",
        "tmin",
      ]),
    );
  });

  it("says where tables go when @ is typed elsewhere", () => {
    const { container } = render(
      <CodeMirrorSqlEditor
        label="SQL"
        value="SELECT 1"
        onChange={vi.fn()}
        tableOptions={named}
      />,
    );
    const view = viewOf();

    view.dispatch({
      changes: { from: 7, insert: "@" },
      selection: { anchor: 8 },
      userEvent: "input.type",
    });

    expect(container.querySelector(".cm-sql-hint")).toHaveTextContent(
      "Tables go after FROM or JOIN.",
    );
  });

  it("marks no table before the table list is known, and never a WITH name", () => {
    const sql = "WITH w AS (SELECT 1) SELECT * FROM w JOIN meteo_tmin ON true";
    const { container, rerender } = render(
      <CodeMirrorSqlEditor
        label="SQL"
        value={sql}
        onChange={vi.fn()}
        readOnly
      />,
    );
    expect(container.querySelector("[class*='cm-sql-table']")).toBeNull();

    rerender(
      <CodeMirrorSqlEditor
        label="SQL"
        value={sql}
        onChange={vi.fn()}
        tableOptions={named}
        bound={{ meteo_tmin: "d/f" }}
        readOnly
      />,
    );
    expect(
      [...container.querySelectorAll("[class*='cm-sql-table']")].map(
        (node) => node.textContent,
      ),
    ).toEqual(["meteo_tmin"]);
  });

  it("quotes a picked column named like an SQL keyword", async () => {
    const sql = "SELECT name FROM people";
    render(
      <CodeMirrorSqlEditor
        label="SQL"
        value={sql}
        onChange={vi.fn()}
        tableOptions={[
          {
            label: "people",
            datasetName: "Staff",
            identifier: '"people"',
            tableKey: "s/p",
            columns: ["name", "user"],
          },
        ]}
        bound={{ people: "s/p" }}
      />,
    );
    const view = viewOf();
    expect(pickNameAt(view, sql.indexOf("name"))).toBe(true);
    await vi.waitFor(() =>
      expect(currentCompletions(view.state).length).toBe(2),
    );
    expect(currentCompletions(view.state)[1].apply).toBe('"user"');
  });

  it("ends a pick when the user types past the name", async () => {
    const sql = "SELECT m.tmin FROM meteo_tmin AS m";
    render(
      <CodeMirrorSqlEditor
        label="SQL"
        value={sql}
        onChange={vi.fn()}
        tableOptions={named}
        bound={{ meteo_tmin: "d/f" }}
      />,
    );
    const view = viewOf();
    pickNameAt(view, sql.indexOf("tmin"));
    const end = view.state.selection.main.to;
    view.dispatch({
      changes: { from: end, insert: ", m." },
      selection: { anchor: end + 4 },
      userEvent: "input.type",
    });
    startCompletion(view);
    await vi.waitFor(() =>
      expect(currentCompletions(view.state).map((o) => o.label)).toEqual([
        "time",
        "tmin",
      ]),
    );
  });

  it("gives no table hint for an @ inside a string", () => {
    const { container } = render(
      <CodeMirrorSqlEditor
        label="SQL"
        value="SELECT 1 WHERE email = 'ab'"
        onChange={vi.fn()}
        tableOptions={named}
      />,
    );
    viewOf().dispatch({
      changes: { from: 25, insert: "@" },
      selection: { anchor: 26 },
      userEvent: "input.type",
    });
    expect(container.querySelector(".cm-sql-hint")).toBeNull();
  });

  it("opens a marked name's list with F2, tables with unknown columns between the fitting and the rest", async () => {
    const sql = "SELECT m.tmin FROM other AS m";
    render(
      <CodeMirrorSqlEditor
        label="SQL"
        value={sql}
        onChange={vi.fn()}
        tableOptions={[
          ...named,
          {
            label: "no_profile.csv",
            datasetName: "Plain",
            identifier: '"no_profile"',
            tableKey: "p/f",
            columns: null,
          },
        ]}
        bound={{ other: null }}
      />,
    );
    const view = viewOf();
    view.dispatch({ selection: { anchor: sql.indexOf("other") + 1 } });
    fireEvent.keyDown(view.contentDOM, { key: "F2" });

    await vi.waitFor(() =>
      expect(currentCompletions(view.state).map((o) => o.label)).toEqual([
        "meteo_tmin",
        "no_profile.csv",
        "udemy.csv",
      ]),
    );
  });
});
