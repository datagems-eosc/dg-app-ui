import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CodeMirrorSqlEditor from "./CodeMirrorSqlEditor";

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
    },
  ];

  it("opens the table list at the cursor when a table can go there", () => {
    const onChange = vi.fn();
    const onInsertTable = vi.fn();
    const props = {
      label: "SQL",
      onChange,
      onInsertTable,
      tableOptions: tables,
    };
    const { rerender } = render(
      <CodeMirrorSqlEditor
        {...props}
        value="SELECT 1 FROM "
        insertTableVersion={0}
      />,
    );
    const view = EditorView.findFromDOM(
      screen.getByRole("textbox", { name: "SQL" }),
    );
    view?.dispatch({ selection: { anchor: "SELECT 1 FROM ".length } });

    rerender(
      <CodeMirrorSqlEditor
        {...props}
        value="SELECT 1 FROM "
        insertTableVersion={1}
      />,
    );

    expect(onInsertTable).toHaveBeenCalledWith(true);
    expect(onChange).toHaveBeenLastCalledWith(
      "SELECT 1 FROM @",
      expect.anything(),
    );
  });

  it("leaves the SQL unchanged when no table can go at the cursor", () => {
    const onChange = vi.fn();
    const onInsertTable = vi.fn();
    const props = {
      label: "SQL",
      onChange,
      onInsertTable,
      tableOptions: tables,
    };
    const { rerender } = render(
      <CodeMirrorSqlEditor
        {...props}
        value="SELECT 1"
        insertTableVersion={0}
      />,
    );

    rerender(
      <CodeMirrorSqlEditor
        {...props}
        value="SELECT 1"
        insertTableVersion={1}
      />,
    );

    expect(onInsertTable).toHaveBeenCalledWith(false);
    expect(screen.getByRole("textbox", { name: "SQL" })).toHaveTextContent(
      /^SELECT 1$/,
    );
  });
});
