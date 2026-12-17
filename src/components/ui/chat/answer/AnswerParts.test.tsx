import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TablePart } from "@/types/chat";
import { AnswerParts } from "./AnswerParts";

const cityTable = (city: string): TablePart => ({
  type: "table",
  table: {
    columns: [
      { columnNumber: 1, name: "city" },
      { columnNumber: 2, name: "rain" },
    ],
    rows: [
      {
        rowNumber: 1,
        cells: [
          { column: "city", value: city },
          { column: "rain", value: 12 },
        ],
      },
    ],
  },
});
const MISSING_PART = "Part of this answer couldn't be loaded.";
const SQL_WITH_LOCATION =
  "SELECT 1 FROM t WHERE (ROUND(CAST(t.latitude AS DECIMAL), 1), ROUND(CAST(t.longitude AS DECIMAL), 1)) IN ((38.0, 23.7))";

const isBefore = (first: HTMLElement, second: HTMLElement) =>
  Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );

describe("AnswerParts", () => {
  it("shows Markdown as formatted text above the table", () => {
    render(
      <AnswerParts
        parts={[
          { type: "markdown", markdown: "### Summer 2024" },
          cityTable("Athens"),
        ]}
      />,
    );

    const heading = screen.getByRole("heading", { name: "Summer 2024" });
    const panel = screen.getByRole("tablist", { name: "Show as" });
    expect(isBefore(heading, panel)).toBe(true);
  });

  it("shows a table above the Markdown that follows it", () => {
    render(
      <AnswerParts
        parts={[
          cityTable("Athens"),
          { type: "markdown", markdown: "### Summer 2024" },
        ]}
      />,
    );

    const heading = screen.getByRole("heading", { name: "Summer 2024" });
    const panel = screen.getByRole("tablist", { name: "Show as" });
    expect(isBefore(panel, heading)).toBe(true);
  });

  it("treats Markdown as generated text", () => {
    const { container } = render(
      <AnswerParts
        parts={[
          {
            type: "markdown",
            markdown: "![Station map](https://example.org/map.png)",
          },
        ]}
      />,
    );

    expect(screen.getByText("Station map")).toBeVisible();
    expect(container.querySelector("img")).toBeNull();
  });

  it("gives each table its own panel, SQL and map", () => {
    render(
      <AnswerParts
        parts={[
          { ...cityTable("Athens"), sqlQuery: "SELECT 1" },
          { ...cityTable("Patras"), sqlQuery: SQL_WITH_LOCATION },
        ]}
      />,
    );

    expect(screen.getByRole("cell", { name: "Athens" })).toBeVisible();
    expect(screen.getByRole("cell", { name: "Patras" })).toBeVisible();
    expect(screen.getAllByRole("tab", { name: "SQL" })).toHaveLength(2);
    const maps = screen.getAllByText("Query location");
    expect(maps).toHaveLength(1);
    expect(
      isBefore(screen.getByRole("cell", { name: "Patras" }), maps[0]),
    ).toBe(true);
  });

  it("draws a table written in the text in the data panel, without SQL or a map", () => {
    render(
      <AnswerParts
        parts={[
          {
            type: "markdown",
            markdown:
              "At 38.0, 23.7:\n\n| City | Rain (mm) |\n| --- | --- |\n| Athens | 12 |",
          },
        ]}
      />,
    );

    expect(screen.getByText("At 38.0, 23.7:")).toBeVisible();
    expect(screen.queryByText("Query location")).toBeNull();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Table",
    ]);
    expect(
      screen.getByRole("columnheader", { name: "Rain (mm)" }),
    ).toBeVisible();
  });

  it("puts every entry in its own border", () => {
    render(
      <AnswerParts
        parts={[
          { type: "markdown", markdown: "Dry summer" },
          { type: "noRows" },
          { type: "unsupported" },
        ]}
        hasMissingPart
      />,
    );

    const borders = [
      "Dry summer",
      "No rows returned.",
      "This part of the answer can't be shown yet.",
      MISSING_PART,
    ].map((text) => screen.getByText(text).closest(".rounded-xl.border"));
    expect(borders).not.toContain(null);
    expect(new Set(borders).size).toBe(4);
  });

  it("says that a query found no rows", () => {
    render(<AnswerParts parts={[{ type: "noRows" }]} />);

    expect(screen.getByText("No rows returned.")).toBeVisible();
    expect(screen.queryByText(MISSING_PART)).toBeNull();
  });

  it("shows the headers of a table without rows", () => {
    const part = cityTable("Athens");
    render(
      <AnswerParts parts={[{ ...part, table: { ...part.table, rows: [] } }]} />,
    );

    expect(screen.getAllByRole("columnheader")).toHaveLength(2);
    expect(screen.getByTestId("answer-panel-title")).toHaveTextContent(
      "0 rows",
    );
  });

  it("notes an unsupported kind at its place", () => {
    render(
      <AnswerParts
        parts={[
          { type: "markdown", markdown: "First" },
          { type: "unsupported" },
          { type: "markdown", markdown: "Last" },
        ]}
      />,
    );

    const note = screen.getByText(
      "This part of the answer can't be shown yet.",
    );
    expect(isBefore(screen.getByText("First"), note)).toBe(true);
    expect(isBefore(note, screen.getByText("Last"))).toBe(true);
    expect(screen.queryByText(MISSING_PART)).toBeNull();
  });

  it("notes a missing part once, under the others", () => {
    render(
      <AnswerParts
        parts={[{ type: "markdown", markdown: "First" }, cityTable("Athens")]}
        hasMissingPart
      />,
    );

    const note = screen.getByText(MISSING_PART);
    expect(isBefore(screen.getByRole("cell", { name: "Athens" }), note)).toBe(
      true,
    );
  });

  it("replaces only the part that breaks while it is drawn", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { type: "table", table: null } as unknown as TablePart;
    render(
      <AnswerParts
        parts={[
          { type: "markdown", markdown: "First" },
          broken,
          { type: "markdown", markdown: "Last" },
        ]}
        hasMissingPart
      />,
    );

    const notes = screen.getAllByText(MISSING_PART);
    const last = screen.getByText("Last");
    expect(notes).toHaveLength(2);
    expect(isBefore(screen.getByText("First"), notes[0])).toBe(true);
    expect(isBefore(notes[0], last)).toBe(true);
    expect(isBefore(last, notes[1])).toBe(true);
  });
});
