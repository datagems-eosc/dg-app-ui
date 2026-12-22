import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CollectionsDropdown } from "./CollectionsDropdown";

it.each([true, false])(
  "reports a failed collection read, keeping any loaded group (partial: %s)",
  (partial) => {
    const retry = vi.fn();
    const mine = {
      id: "m",
      name: "Books",
      datasets: [{ id: "b", name: "Atlas", code: "one" }],
    };
    render(
      <CollectionsDropdown
        collections={{
          apiCollections: [],
          collections: [],
          extraCollections: partial ? [mine] : [],
          isLoading: false,
          failure: {
            error: { text: "Couldn’t load collections." },
            scope: partial ? "platform" : "all",
            retry,
          },
        }}
        selectedCollection={null}
        onSelectCollection={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Collections" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      partial
        ? "Couldn’t load platform collections."
        : "Couldn’t load collections.",
    );
    expect(screen.queryByText("No collections available")).toBeNull();
    if (partial) expect(screen.getByText("Books")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  },
);
it("opens the picker from the keyboard and returns focus on Escape", () => {
  render(
    <CollectionsDropdown
      collections={{
        apiCollections: [],
        collections: [],
        extraCollections: [],
        isLoading: false,
      }}
      selectedCollection={null}
      onSelectCollection={vi.fn()}
    />,
  );
  const trigger = screen.getByRole("button", { name: "Collections" });
  trigger.focus();
  fireEvent.click(trigger, { detail: 0 });
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  const current = screen.getByRole("button", {
    name: "No collection",
    pressed: true,
  });
  expect(current).toHaveFocus();
  fireEvent.keyDown(current, { key: "Escape" });
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("No collection")).toBeNull();
});
it("keeps full names, counts visible members and separates same-name IDs", () => {
  const platform = {
    id: "p",
    name: "Custom Collection",
    datasets: [{ id: "one", name: "One", code: "one" }],
    datasetCount: 4,
  };
  const mine = { ...platform, id: "m" };
  const select = vi.fn();
  render(
    <CollectionsDropdown
      collections={{
        apiCollections: [
          platform,
          { id: "hidden", name: "Hidden", datasetCount: 2 },
        ],
        extraCollections: [mine],
        collections: [],
        isLoading: false,
      }}
      selectedCollection={platform}
      onSelectCollection={select}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Custom Collection" }));
  expect(screen.getByText("Platform")).toBeVisible();
  expect(screen.getByText("My collections")).toBeVisible();
  expect(screen.queryByText("Hidden")).toBeNull();
  expect(screen.getAllByText("1")).toHaveLength(2);
  expect(
    screen.getByRole("link", { name: "Manage my collections" }),
  ).toHaveAttribute("href", "/collections");
  fireEvent.click(screen.getAllByText("Custom Collection")[2]);
  expect(select).toHaveBeenCalledWith(mine);
});
