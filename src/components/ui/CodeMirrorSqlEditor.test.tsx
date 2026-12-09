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
    expect(editor).toHaveAttribute("aria-multiline", "true");
    expect(editor).toHaveTextContent("SELECT * FROM tmin");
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
