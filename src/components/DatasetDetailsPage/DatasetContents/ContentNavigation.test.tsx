import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type {
  DatasetContentItem,
  DatasetContents,
} from "@/lib/datasetContents";
import { ContentPicker, ContentRail } from "./ContentNavigation";

const item = (
  id: string,
  name: string,
  extra: Partial<DatasetContentItem> = {},
): DatasetContentItem => ({
  id,
  sourceId: id,
  name,
  kind: "table",
  format: "Table",
  ambiguous: false,
  summaries: [],
  entry: { id, name, data: { type: "json" } } as DatasetContentItem["entry"],
  ...extra,
});

const tables = (count: number): DatasetContents => ({
  items: Array.from({ length: count }, (_, index) =>
    item(`t${index}`, `meteo_${index}`),
  ),
  unlinked: [],
  unreadable: false,
  noun: { one: "table", many: "tables" },
  sameFormat: true,
  severalParents: false,
});

function Navigation({
  contents,
  picker = false,
}: {
  contents: DatasetContents;
  picker?: boolean;
}) {
  const [selectedId, setSelectedId] = useState(contents.items[0].id);
  const Nav = picker ? ContentPicker : ContentRail;
  return (
    <>
      <Nav
        contents={contents}
        selectedId={selectedId}
        onSelect={setSelectedId}
      />
      <span data-testid="current">{selectedId}</span>
    </>
  );
}

const selected = () => screen.getByRole("status");
const current = () => screen.getByTestId("current").textContent;

describe("ContentRail", () => {
  it("names each row's database when the tables come from several", () => {
    const contents: DatasetContents = {
      ...tables(0),
      items: [
        item("a", "readings", { parentName: "ds (db-a.example.org)" }),
        item("b", "readings", { parentName: "ds (db-b.example.org)" }),
      ],
      severalParents: true,
    };
    render(<Navigation contents={contents} />);
    const nav = screen.getByRole("navigation", { name: "Dataset tables" });
    expect(
      within(nav)
        .getAllByRole("button")
        .map((row) => row.textContent),
    ).toEqual([
      "readingsIn ds (db-a.example.org)",
      "readingsIn ds (db-b.example.org)",
    ]);
  });

  it("lists each item once under a heading with the count", () => {
    render(<Navigation contents={tables(3)} />);
    const nav = screen.getByRole("navigation", { name: "Dataset tables" });
    expect(
      within(nav).getByRole("heading", { name: /^Tables\s*3$/ }),
    ).toBeInTheDocument();
    expect(
      within(nav)
        .getAllByRole("button")
        .map((row) => row.textContent),
    ).toEqual(["meteo_0", "meteo_1", "meteo_2"]);
    expect(
      within(nav).getByRole("button", { name: "meteo_0" }),
    ).toHaveAttribute("aria-current", "true");
  });

  it("selects on click and marks the selection", () => {
    render(<Navigation contents={tables(3)} />);
    fireEvent.click(screen.getByRole("button", { name: "meteo_2" }));
    expect(current()).toBe("t2");
    expect(screen.getByRole("button", { name: "meteo_2" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("is one Tab stop moved with the arrows, Home and End", () => {
    render(<Navigation contents={tables(3)} />);
    const rows = screen.getAllByRole("button");
    expect(rows.map((row) => row.tabIndex)).toEqual([0, -1, -1]);
    rows[0].focus();
    fireEvent.keyDown(rows[0], { key: "ArrowDown" });
    expect(rows[1]).toHaveFocus();
    fireEvent.keyDown(rows[1], { key: "End" });
    expect(rows[2]).toHaveFocus();
    fireEvent.keyDown(rows[2], { key: "ArrowDown" });
    expect(rows[2]).toHaveFocus();
    fireEvent.keyDown(rows[2], { key: "Home" });
    expect(rows[0]).toHaveFocus();
    fireEvent.keyDown(rows[0], { key: "ArrowUp" });
    expect(rows[0]).toHaveFocus();
    fireEvent.keyDown(rows[0], { key: "End" });
    fireEvent.keyDown(rows[2], { key: "Enter" });
    fireEvent.click(rows[2]);
    expect(current()).toBe("t2");
  });

  it("offers no search for a short list", () => {
    render(<Navigation contents={tables(7)} />);
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("searches a long list and says when nothing matches", () => {
    render(<Navigation contents={tables(14)} />);
    const search = screen.getByRole("searchbox", { name: "Search tables" });
    fireEvent.change(search, { target: { value: "meteo_1" } });
    expect(screen.getAllByRole("button").map((row) => row.textContent)).toEqual(
      ["meteo_1", "meteo_10", "meteo_11", "meteo_12", "meteo_13"],
    );
    expect(selected()).toHaveTextContent("5 found");
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(selected()).toHaveTextContent("No tables found");
  });

  it("shows format and size only where they tell items apart", () => {
    render(
      <Navigation
        contents={{
          ...tables(1),
          items: [
            item("a", "a.csv", { kind: "file", format: "CSV", size: "1.0 MB" }),
            item("b", "b.pdf", {
              kind: "file",
              format: "PDF",
              size: "2.0 MB",
              entry: undefined,
            }),
          ],
          noun: { one: "file", many: "files" },
          sameFormat: false,
        }}
      />,
    );
    expect(
      screen.getByRole("heading", { name: /^Files\s*2$/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /a\.csv/ })).toHaveTextContent(
      "a.csvCSV · 1.0 MB",
    );
    expect(screen.getByRole("button", { name: /b\.pdf/ })).toHaveTextContent(
      "b.pdfPDF · 2.0 MB · No preview",
    );
  });
});

describe("ContentPicker", () => {
  it("shows the selection and its place, and steps with previous and next", () => {
    render(<Navigation contents={tables(3)} picker />);
    const nav = screen.getByRole("navigation", { name: "Choose a table" });
    const trigger = within(nav).getByRole("button", { expanded: false });
    expect(trigger).toHaveTextContent("meteo_01 of 3");
    const previous = screen.getByRole("button", { name: "Previous table" });
    const next = screen.getByRole("button", { name: "Next table" });
    expect(previous).toBeDisabled();
    fireEvent.click(next);
    fireEvent.click(next);
    expect(current()).toBe("t2");
    expect(trigger).toHaveTextContent("meteo_23 of 3");
    expect(next).toBeDisabled();
    fireEvent.click(previous);
    expect(current()).toBe("t1");
  });

  it("opens a list, selects from it and closes, and Escape returns focus", () => {
    render(<Navigation contents={tables(3)} picker />);
    const trigger = screen.getByRole("button", { expanded: false });
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "meteo_1" }));
    expect(current()).toBe("t1");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("button", { name: "meteo_1" }), {
      key: "Escape",
    });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
  });
});
