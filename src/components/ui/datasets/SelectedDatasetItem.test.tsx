import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DatasetUnion } from "@/types/datasets";
import SelectedDatasetItem from "./SelectedDatasetItem";

const renderItem = (dataset: Record<string, unknown>) =>
  render(
    <SelectedDatasetItem
      dataset={{ id: "d1", title: "Rain", ...dataset } as DatasetUnion}
      isExpanded={false}
      onToggleExpanded={vi.fn()}
      onRemoveDataset={vi.fn()}
    />,
  );

describe("SelectedDatasetItem access", () => {
  it("shows the dataset's own access", () => {
    renderItem({ access: "Open Access" });

    expect(screen.getByText("Open Access")).toBeInTheDocument();
  });

  it("shows no access when the dataset has none", () => {
    renderItem({ permissions: [] });

    expect(screen.queryByText("Restricted")).toBeNull();
    expect(screen.queryByText("Open Access")).toBeNull();
  });

  it("does not show the caller's permissions as access", () => {
    renderItem({ permissions: ["browsedataset"] });

    expect(screen.queryByText("Open Access")).toBeNull();
  });
});

describe("SelectedDatasetItem remove control", () => {
  const renderRemovable = (
    props: { hideRemoveDataset?: boolean; removeDisabled?: boolean } = {},
  ) => {
    const onRemoveDataset = vi.fn();
    const onToggleExpanded = vi.fn();
    render(
      <SelectedDatasetItem
        dataset={{ id: "d1", title: "Rain" } as DatasetUnion}
        isExpanded={false}
        onToggleExpanded={onToggleExpanded}
        onRemoveDataset={onRemoveDataset}
        {...props}
      />,
    );
    return { onRemoveDataset, onToggleExpanded };
  };

  it("removes the dataset from the selection by its id", () => {
    const { onRemoveDataset, onToggleExpanded } = renderRemovable();

    fireEvent.click(screen.getByRole("button", { name: "Remove Rain" }));

    expect(onRemoveDataset).toHaveBeenCalledExactlyOnceWith("d1");
    expect(onToggleExpanded).not.toHaveBeenCalled();
  });

  it("shows the control while the card is collapsed", () => {
    renderRemovable();

    expect(screen.getByRole("button", { name: "Remove Rain" })).toBeVisible();
  });

  it("disables the control while removing is not allowed", () => {
    renderRemovable({ removeDisabled: true });

    expect(screen.getByRole("button", { name: "Remove Rain" })).toBeDisabled();
  });

  it("has no remove control when removing is hidden", () => {
    renderRemovable({ hideRemoveDataset: true });

    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });
});

describe("SelectedDatasetItem details", () => {
  it("links an expanded dataset to its page instead of a disabled Preview", () => {
    render(
      <SelectedDatasetItem
        dataset={{ id: "d1", title: "Rain" } as DatasetUnion}
        isExpanded
        onToggleExpanded={vi.fn()}
        onRemoveDataset={vi.fn()}
      />,
    );

    expect(screen.getByRole("link", { name: "Details" })).toHaveAttribute(
      "href",
      "/datasets/d1",
    );
    expect(screen.queryByText("Preview")).toBeNull();
  });
});
