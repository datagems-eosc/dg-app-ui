import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubLayout } from "@/components/ui/__testing__/layout";
import DatasetCollectionSection from "./DatasetCollectionSection";

afterEach(() => vi.restoreAllMocks());

const collections = (...names: string[]) =>
  names.map((name, index) => ({ id: String(index), name }));

describe("DatasetCollectionSection", () => {
  it.each(["Meteo", ""])(
    "keeps a working Add action with collection label %j",
    (displayCollection) => {
      const onAddClick = vi.fn();
      render(
        <DatasetCollectionSection
          collections={collections(displayCollection)}
          onAddClick={onAddClick}
        />,
      );
      expect(
        screen.getByRole("heading", { name: "Collections" }),
      ).toBeInTheDocument();
      if (displayCollection)
        expect(screen.getByText(displayCollection)).toBeInTheDocument();
      fireEvent.click(
        screen.getByRole("button", { name: "Add to collection" }),
      );
      expect(onAddClick).toHaveBeenCalledTimes(1);
    },
  );

  it("titles the section without an icon", () => {
    render(<DatasetCollectionSection collections={[]} onAddClick={vi.fn()} />);
    expect(
      screen.getByRole("heading", { name: "Collections" }).querySelector("svg"),
    ).toBeNull();
  });
});

it("lists all dataset memberships and says so when there are none", () => {
  const { rerender } = render(
    <DatasetCollectionSection
      collections={collections("First", "Second")}
      onAddClick={vi.fn()}
    />,
  );
  expect(
    within(screen.getByRole("list", { name: "Collections" }))
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["First", "Second"]);
  rerender(<DatasetCollectionSection collections={[]} onAddClick={vi.fn()} />);
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  expect(screen.getByText("Not in a collection")).toBeInTheDocument();
});

it("folds many collections to two lines with +N more", () => {
  stubLayout({ width: 280 });
  const names = Array.from({ length: 30 }, (_, i) => `Collection ${i + 1}`);
  render(
    <DatasetCollectionSection
      collections={collections(...names)}
      onAddClick={vi.fn()}
    />,
  );
  const more = screen.getByRole("button", { name: /^\+\d+ more collections$/ });
  fireEvent.click(more);
  expect(
    within(screen.getByRole("list", { name: "Collections" })).getByText(
      "Collection 30",
    ),
  ).toBeInTheDocument();
});

describe("one row on a phone card", () => {
  const onTitleRow = (text: string) =>
    screen
      .getByRole("heading", { name: "Collections" })
      .parentElement?.contains(screen.getByText(text)) ?? false;

  it("puts the empty state between the title and Add when they fit", () => {
    // Collections 104 + 8 + "Not in a collection" 168 + 8 + Add 40 = 328
    stubLayout({ width: 358 });
    render(<DatasetCollectionSection collections={[]} onAddClick={vi.fn()} />);
    expect(onTitleRow("Not in a collection")).toBe(true);
    expect(
      screen.getByRole("button", { name: "Add to collection" }),
    ).toBeInTheDocument();
  });

  it("stacks the empty state when the row is too narrow", () => {
    stubLayout({ width: 320 });
    render(<DatasetCollectionSection collections={[]} onAddClick={vi.fn()} />);
    expect(onTitleRow("Not in a collection")).toBe(false);
    expect(screen.getByText("Not in a collection")).toBeInTheDocument();
  });

  it("puts chips on the row when they all fit", () => {
    stubLayout({ width: 358 });
    render(
      <DatasetCollectionSection
        collections={collections("Meteo")}
        onAddClick={vi.fn()}
      />,
    );
    expect(
      screen
        .getByRole("heading", { name: "Collections" })
        .parentElement?.contains(
          screen.getByRole("list", { name: "Collections" }),
        ),
    ).toBe(true);
  });

  it("stacks chips that do not fit beside the title", () => {
    stubLayout({ width: 358 });
    render(
      <DatasetCollectionSection
        collections={collections("Climate observations", "Marine archive")}
        onAddClick={vi.fn()}
      />,
    );
    expect(
      screen
        .getByRole("heading", { name: "Collections" })
        .parentElement?.contains(
          screen.getByRole("list", { name: "Collections" }),
        ),
    ).toBe(false);
  });

  it("stacks on a wide card", () => {
    stubLayout({ width: 600 });
    render(<DatasetCollectionSection collections={[]} onAddClick={vi.fn()} />);
    expect(onTitleRow("Not in a collection")).toBe(false);
  });
});
