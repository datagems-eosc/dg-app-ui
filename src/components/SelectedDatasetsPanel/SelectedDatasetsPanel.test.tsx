import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { describe, expect, it, vi } from "vitest";
import SelectedDatasetsPanel from "./SelectedDatasetsPanel";

describe("SelectedDatasetsPanel – notice", () => {
  it("shows a notice under the header", () => {
    render(
      <SelectedDatasetsPanel
        selectedDatasetIds={[]}
        datasets={[]}
        onRemoveDataset={vi.fn()}
        notice={<p>2 datasets were removed</p>}
      />,
    );

    const heading = screen.getByRole("heading", {
      name: "Selected Datasets (0)",
    });
    const notice = screen.getByText("2 datasets were removed");
    expect(screen.getByRole("status")).toContainElement(notice);
    expect(
      heading.compareDocumentPosition(notice) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("keeps an empty status region without a notice, so a later notice is announced", () => {
    render(
      <SelectedDatasetsPanel
        selectedDatasetIds={[]}
        datasets={[]}
        onRemoveDataset={vi.fn()}
      />,
    );

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});

describe("SelectedDatasetsPanel – adding datasets", () => {
  const renderPanel = (
    props: Partial<React.ComponentProps<typeof SelectedDatasetsPanel>>,
  ) =>
    render(
      <SelectedDatasetsPanel
        selectedDatasetIds={[]}
        datasets={[]}
        onRemoveDataset={vi.fn()}
        {...props}
      />,
    );
  const addButton = () =>
    screen.queryByRole("button", { name: "Add datasets" });

  it("offers it when nothing is selected", async () => {
    const onAddDatasets = vi.fn();
    renderPanel({ onAddDatasets });

    await userEvent.click(addButton() as HTMLElement);

    expect(onAddDatasets).toHaveBeenCalledOnce();
  });

  it("shows it disabled while the page is busy", () => {
    renderPanel({ onAddDatasets: vi.fn(), isAddDisabled: true });

    expect(addButton()).toBeDisabled();
  });

  it("is left out on pages that don't pass it", () => {
    renderPanel({ onDeselectAll: vi.fn() });

    expect(addButton()).toBeNull();
  });
});

describe("SelectedDatasetsPanel – close button", () => {
  it("is named for screen readers and shows no tooltip", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <SelectedDatasetsPanel
        selectedDatasetIds={[]}
        datasets={[]}
        onRemoveDataset={vi.fn()}
        onClose={onClose}
      />,
    );

    const close = screen.getByRole("button", { name: "Close panel" });
    await user.hover(close);
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(screen.queryByText("Close panel")).not.toBeInTheDocument();
    await user.click(close);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("SelectedDatasetsPanel – removing while busy", () => {
  const renderPanel = (isRemoveDisabled: boolean) => {
    const onRemoveDataset = vi.fn();
    const onDeselectAll = vi.fn();
    render(
      <SelectedDatasetsPanel
        selectedDatasetIds={["d1", "gone"]}
        datasets={[{ id: "d1", title: "Rain" } as never]}
        selectedDatasetNamesMap={{ gone: "Old station" }}
        onRemoveDataset={onRemoveDataset}
        onDeselectAll={onDeselectAll}
        isRemoveDisabled={isRemoveDisabled}
      />,
    );
    return { onRemoveDataset, onDeselectAll };
  };
  const missingRemove = () =>
    screen
      .getByRole("heading", { name: "Old station" })
      .parentElement?.querySelector("button") as HTMLButtonElement;

  it("disables every way to remove datasets", async () => {
    const { onRemoveDataset, onDeselectAll } = renderPanel(true);

    expect(screen.getByRole("button", { name: "Remove Rain" })).toBeDisabled();
    expect(missingRemove()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Deselect All" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Deselect All" }));
    expect(onDeselectAll).not.toHaveBeenCalled();
    expect(onRemoveDataset).not.toHaveBeenCalled();
  });

  it("allows removing otherwise", () => {
    renderPanel(false);

    expect(screen.getByRole("button", { name: "Remove Rain" })).toBeEnabled();
    expect(missingRemove()).toBeEnabled();
    expect(screen.getByRole("button", { name: "Deselect All" })).toBeEnabled();
  });
});

describe("SelectedDatasetsPanel – one primary action", () => {
  const base = {
    selectedDatasetIds: ["d1"],
    datasets: [{ id: "d1", title: "Rain" } as never],
    onRemoveDataset: vi.fn(),
  };

  it("offers only Chat with your data when opened for chat", () => {
    render(<SelectedDatasetsPanel {...base} onChatWithData={vi.fn()} />);

    expect(
      screen.getByRole("button", { name: "Chat with your data" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Add to collection" }),
    ).not.toBeInTheDocument();
  });

  it("offers only Add to collection, in the footer, when opened for a collection", async () => {
    const user = userEvent.setup();
    const onAddToCollection = vi.fn();
    render(
      <SelectedDatasetsPanel
        {...base}
        onAddToCollection={onAddToCollection}
        onDeselectAll={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "Chat with your data" }),
    ).not.toBeInTheDocument();
    const buttons = screen.getAllByRole("button");
    const add = screen.getByRole("button", { name: "Add to collection" });
    expect(buttons.indexOf(add)).toBe(
      buttons.indexOf(screen.getByRole("button", { name: "Deselect All" })) - 1,
    );
    await user.click(add);
    expect(onAddToCollection).toHaveBeenCalledOnce();
  });

  it("disables Add to collection with nothing selected", () => {
    render(
      <SelectedDatasetsPanel
        {...base}
        selectedDatasetIds={[]}
        onAddToCollection={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Add to collection" }),
    ).toBeDisabled();
  });
});
