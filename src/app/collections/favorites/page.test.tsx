import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test, vi } from "vitest";
import FavoritesPage from "./page";

const state = vi.hoisted(() => ({
  favoriteDatasets: [{ id: "onboarded-dataset" }],
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/contexts/DatasetContext", () => ({ useDataset: () => state }));
vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/Browse", () => ({
  default: ({
    onSelectedDatasetsChange,
    onAddToCollection,
  }: {
    onSelectedDatasetsChange: (ids: string[]) => void;
    onAddToCollection: () => void;
  }) => (
    <>
      <button
        type="button"
        onClick={() => onSelectedDatasetsChange(["onboarded-dataset"])}
      >
        Select dataset
      </button>
      <button type="button" onClick={onAddToCollection}>
        Add to collection
      </button>
    </>
  ),
}));
vi.mock("@/components/CreateCollectionModal", () => ({
  default: ({
    selectedDatasets,
    isVisible,
  }: {
    selectedDatasets: string[];
    isVisible: boolean;
  }) => (isVisible ? <output>{selectedDatasets.join(", ")}</output> : null),
}));

test("the collection action loses access to a favorite that is no longer available", () => {
  const { rerender } = render(<FavoritesPage />);
  fireEvent.click(screen.getByRole("button", { name: "Select dataset" }));
  fireEvent.click(screen.getByRole("button", { name: "Add to collection" }));
  expect(screen.getByRole("status")).toHaveTextContent("onboarded-dataset");

  state.favoriteDatasets = [];
  rerender(<FavoritesPage />);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
