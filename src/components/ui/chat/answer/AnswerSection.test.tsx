import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { TableData } from "@/types/chat";
import { AnswerSection } from "./AnswerSection";

describe("AnswerSection", () => {
  it("says so when the answer's table can't be read, instead of dropping it", () => {
    const table = {
      columns: [{ columnNumber: 1, name: "a" }],
      rows: [null],
    } as unknown as TableData;
    render(<AnswerSection part={{ type: "table", table }} />);
    expect(
      screen.getByText("The answer's table couldn't be shown."),
    ).toBeVisible();
  });

  it("shows nothing for an answer with an empty table", () => {
    const { container } = render(
      <AnswerSection
        part={{ type: "table", table: { columns: [], rows: [] } }}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
