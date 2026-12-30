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

  it.each([
    ["dates", ["2020-07-01", "2020-07-02"], ["Table", "Chart", "SQL"]],
    [
      "times",
      ["2020-07-01T11:00:00Z", "2020-07-02T11:00:00Z"],
      ["Table", "Chart", "SQL"],
    ],
    ["month numbers", ["1", "2"], ["Table", "SQL"]],
    ["years", ["2000", "2001"], ["Table", "SQL"]],
  ])(
    "offers the same views as before for a table with %s",
    (_, times, views) => {
      const table: TableData = {
        columns: [
          { columnNumber: 0, name: "day" },
          { columnNumber: 1, name: "avg_tmean_celsius" },
        ],
        rows: times.map((value, rowNumber) => ({
          rowNumber,
          cells: [
            { column: "day", value },
            { column: "avg_tmean_celsius", value: 20.5 + rowNumber },
          ],
        })),
      };
      render(
        <AnswerSection part={{ type: "table", table, sqlQuery: "SELECT 1" }} />,
      );

      expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(
        views,
      );
    },
  );

  it("shows a dash for an average over no data", () => {
    const table: TableData = {
      columns: [{ columnNumber: 0, name: "avg_tmean_celsius" }],
      rows: [{ rowNumber: 0, cells: [{ column: "avg_tmean_celsius" }] }],
    };
    render(<AnswerSection part={{ type: "table", table }} />);

    expect(screen.getByRole("tabpanel", { name: "Value" })).toHaveTextContent(
      "— Avg tmean (°C)",
    );
  });
});
