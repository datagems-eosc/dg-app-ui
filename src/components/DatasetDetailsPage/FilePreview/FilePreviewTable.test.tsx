import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import FilePreviewTable from "./FilePreviewTable";

it("sorts through a keyboard button and announces its direction", () => {
  render(
    <FilePreviewTable
      columns={[{ id: "a", name: "Score", type: "number", visible: true }]}
      rows={[
        { id: "1", cells: [{ columnId: "a", value: 2 }] },
        { id: "2", cells: [{ columnId: "a", value: 1 }] },
      ]}
      totalRows={9546}
      statistics={[]}
      onShowColumnsClick={vi.fn()}
    />,
  );
  const sort = screen.getByRole("button", { name: "Score" });
  fireEvent.click(sort);
  expect(sort.closest("th")).toHaveAttribute("aria-sort", "ascending");
  expect(
    within(screen.getAllByRole("row")[1]).getByText("1"),
  ).toBeInTheDocument();
  fireEvent.click(sort);
  expect(sort.closest("th")).toHaveAttribute("aria-sort", "descending");
  fireEvent.click(sort);
  expect(sort.closest("th")).not.toHaveAttribute("aria-sort");
  expect(screen.getByText("2 example rows of 9,546")).toBeInTheDocument();
});
it.each([undefined, 0])(
  "does not turn an unknown total into a sample count, preserves zero %j",
  (totalRows) => {
    render(
      <FilePreviewTable
        columns={[]}
        rows={[]}
        totalRows={totalRows}
        statistics={[]}
        onShowColumnsClick={vi.fn()}
      />,
    );
    expect(
      screen.getByText(
        totalRows === 0
          ? "0 example rows of 0"
          : "0 example rows. Total rows not available.",
      ),
    ).toBeInTheDocument();
  },
);
it("preserves zero unique values and does not invent histogram units", () => {
  const { container } = render(
    <FilePreviewTable
      columns={[
        { id: "a", name: "Category", type: "categorical", visible: true },
        { id: "b", name: "Score", type: "number", visible: true },
      ]}
      rows={[]}
      totalRows={10}
      statistics={[
        { columnId: "a", uniqueValues: 0 },
        { columnId: "b", min: 1, max: 2, distribution: [1, 2] },
      ]}
      onShowColumnsClick={() => {}}
    />,
  );
  expect(screen.getByText("0 unique")).toBeInTheDocument();
  expect(container.textContent).not.toContain("°C");
});
it("shows a compact unique count under any column name that has one", () => {
  render(
    <FilePreviewTable
      columns={[
        { id: "a", name: "Region", type: "categorical", visible: true },
        { id: "b", name: "Year", type: "number", visible: true },
      ]}
      rows={[]}
      statistics={[
        { columnId: "a", uniqueValues: 12345 },
        { columnId: "b", uniqueValues: 40 },
      ]}
      onShowColumnsClick={vi.fn()}
    />,
  );
  const [region, year] = screen.getAllByRole("columnheader");
  expect(within(region).getByText("12,345 unique")).toBeInTheDocument();
  expect(within(year).getByText("40 unique")).toBeInTheDocument();
  expect(screen.queryByText("Unique values")).not.toBeInTheDocument();
});
it("shows a histogram for a numeric column with a distribution", () => {
  render(
    <FilePreviewTable
      columns={[{ id: "b", name: "Score", type: "numeric", visible: true }]}
      rows={[]}
      statistics={[
        {
          columnId: "b",
          min: 1,
          max: 9,
          distribution: [1, 3],
          uniqueValues: 5,
        },
      ]}
      onShowColumnsClick={vi.fn()}
    />,
  );
  const [score] = screen.getAllByRole("columnheader");
  expect(within(score).getByText("1")).toBeInTheDocument();
  expect(within(score).getByText("9")).toBeInTheDocument();
  expect(screen.queryByText("5 unique")).not.toBeInTheDocument();
});
it.each([
  ["no statistics", []],
  ["statistics without values", [{ columnId: "a" }, { columnId: "b" }]],
  [
    "a numeric distribution without bounds",
    [{ columnId: "b", distribution: [1, 2] }],
  ],
])("adds no filler for a missing statistic: %s", (_case, statistics) => {
  render(
    <FilePreviewTable
      columns={[
        { id: "a", name: "Region", type: "categorical", visible: true },
        { id: "b", name: "Score", type: "number", visible: true },
      ]}
      rows={[{ id: "1", cells: [{ columnId: "a", value: "North" }] }]}
      statistics={statistics}
      onShowColumnsClick={vi.fn()}
    />,
  );
  expect(screen.queryByText("Not available")).not.toBeInTheDocument();
  expect(screen.queryByText(/unique/i)).not.toBeInTheDocument();
  expect(screen.getAllByRole("columnheader")).toHaveLength(2);
});
it("leaves only the column without a statistic blank", () => {
  render(
    <FilePreviewTable
      columns={[
        { id: "a", name: "Region", type: "categorical", visible: true },
        { id: "c", name: "Notes", type: "categorical", visible: true },
      ]}
      rows={[]}
      statistics={[{ columnId: "a", uniqueValues: 3 }]}
      onShowColumnsClick={vi.fn()}
    />,
  );
  const [region, notes] = screen.getAllByRole("columnheader");
  expect(within(region).getByText("3 unique")).toBeInTheDocument();
  expect(notes).toHaveTextContent(/^Notes$/);
});
