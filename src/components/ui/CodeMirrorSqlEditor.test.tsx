import { EditorView } from "@codemirror/view";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CodeMirrorSqlEditor from "./CodeMirrorSqlEditor";
import { selectSqlTable, tableSelections } from "./sqlTableAutocomplete";

describe("CodeMirrorSqlEditor", () => {
  it("shows the value in a labelled multiline textbox", () => {
    render(
      <CodeMirrorSqlEditor
        label="SQL"
        value="SELECT * FROM tmean"
        onChange={vi.fn()}
      />,
    );

    const editor = screen.getByRole("textbox", { name: "SQL" });
    expect(editor).toHaveAttribute("aria-multiline", "true");
    expect(editor).toHaveTextContent("SELECT * FROM tmean");
  });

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

    expect(screen.getByRole("textbox", { name: "SQL" })).toHaveTextContent(
      "SELECT * FROM tmin",
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("can be read-only and switch back to editable", () => {
    const props = { label: "SQL", value: "SELECT 1", onChange: vi.fn() };
    const { rerender } = render(<CodeMirrorSqlEditor {...props} readOnly />);

    expect(screen.getByRole("textbox", { name: "SQL" })).toHaveAttribute(
      "aria-readonly",
      "true",
    );

    rerender(<CodeMirrorSqlEditor {...props} />);

    expect(screen.getByRole("textbox", { name: "SQL" })).not.toHaveAttribute(
      "aria-readonly",
    );
  });

  it("shows the placeholder while empty", () => {
    render(
      <CodeMirrorSqlEditor
        label="SQL"
        value=""
        onChange={vi.fn()}
        placeholder="SELECT …"
      />,
    );

    expect(screen.getByText("SELECT …")).toBeInTheDocument();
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
});

it("clears a table choice on reset even when the displayed SQL is identical", () => {
  const value = 'SELECT * FROM "stations"';
  const props = { label: "SQL", value, onChange: vi.fn() };
  const { rerender } = render(
    <CodeMirrorSqlEditor {...props} resetVersion={0} />,
  );
  const editor = screen.getByRole("textbox", { name: "SQL" });
  const view = EditorView.findFromDOM(editor);
  if (!view) throw new Error("SQL editor is missing");
  act(() =>
    selectSqlTable(
      view,
      value.indexOf('"'),
      value.length,
      '"stations"',
      "adige/stations",
    ),
  );
  expect(view.state.field(tableSelections)).toHaveLength(1);
  rerender(<CodeMirrorSqlEditor {...props} resetVersion={1} />);
  expect(editor).toHaveTextContent(value);
  expect(view.state.field(tableSelections)).toEqual([]);
});
