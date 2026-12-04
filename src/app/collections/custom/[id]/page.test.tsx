import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import CustomCollectionPage from "./page";

const state = vi.hoisted(() => ({
  collectionId: "current-collection",
  principal: "current-user",
  queryUserCollections: vi.fn(),
  queryDatasets: vi.fn(),
  addDataset: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: state.collectionId }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
    hasToken: Boolean(state.principal),
    sessionPrincipalId: state.principal || null,
    queryUserCollections: state.queryUserCollections,
    queryDatasets: state.queryDatasets,
    addDatasetToUserCollection: state.addDataset,
  }),
}));
vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => ({
    collections: [],
    extraCollections: [{ id: state.collectionId, name: "My collection" }],
    updateCollection: vi.fn(),
    notifyCollectionModified: vi.fn(),
  }),
}));
vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/FeatureFlagGuard", () => ({
  FeatureFlagGuard: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/CreateCollectionModal", () => ({ default: () => null }));
vi.mock("@/components/Browse", () => ({
  default: ({
    datasets,
    error,
    customActionButtons,
    isModal,
    onSelectedDatasetsChange,
  }: {
    datasets: { id: string; title: string }[];
    error?: string;
    isModal?: boolean;
    onSelectedDatasetsChange: (ids: string[]) => void;
    customActionButtons?: { label: string; onClick: () => void }[];
  }) => (
    <>
      {error && <p role="alert">{error}</p>}
      {datasets.map((dataset) =>
        isModal ? (
          <button
            key={dataset.id}
            type="button"
            onClick={() => onSelectedDatasetsChange([dataset.id])}
          >
            {dataset.title}
          </button>
        ) : (
          <p key={dataset.id}>{dataset.title}</p>
        ),
      )}
      {customActionButtons?.map(({ label, onClick }) => (
        <button key={label} type="button" onClick={onClick}>
          {label}
        </button>
      ))}
    </>
  ),
}));

beforeEach(() => {
  state.collectionId = "current-collection";
  state.principal = "current-user";
  state.addDataset.mockReset().mockResolvedValue({});
  state.queryUserCollections.mockReset().mockResolvedValue({
    items: [{ id: "current-collection", datasets: [{ id: "new-member" }] }],
  });
  state.queryDatasets.mockReset().mockResolvedValue({
    items: [{ id: "new-member", name: "Newly onboarded dataset" }],
  });
});

test("the custom collection displays members returned for its ID", async () => {
  render(<CustomCollectionPage />);

  expect(await screen.findByText("Newly onboarded dataset")).toBeVisible();
  expect(state.queryUserCollections).toHaveBeenCalledWith(
    expect.objectContaining({ ids: ["current-collection"] }),
  );
  expect(state.queryDatasets).toHaveBeenCalledWith(
    expect.objectContaining({ ids: ["new-member"] }),
  );
});

test("the collection does not list a dataset outside its returned membership", async () => {
  state.queryDatasets.mockResolvedValue({
    items: [
      { id: "new-member", name: "Newly onboarded dataset" },
      { id: "different-member", name: "Another collection's dataset" },
    ],
  });
  render(<CustomCollectionPage />);

  expect(await screen.findByText("Newly onboarded dataset")).toBeVisible();
  expect(
    screen.queryByText("Another collection's dataset"),
  ).not.toBeInTheDocument();
});

test("the collection displays members beyond the Gateway's request limit", async () => {
  const ids = Array.from({ length: 101 }, (_, index) => `member-${index}`);
  state.queryUserCollections.mockResolvedValue({
    items: [{ id: state.collectionId, datasets: ids.map((id) => ({ id })) }],
  });
  state.queryDatasets.mockImplementation(async ({ ids, page }) => ({
    items: ids.slice(0, page.Size).map((id: string) => ({ id, name: id })),
  }));

  render(<CustomCollectionPage />);

  expect(await screen.findByText("member-100")).toBeVisible();
  expect(state.queryDatasets).toHaveBeenCalledTimes(2);
});

test("the edit action saves the dataset chosen from the authenticated catalogue", async () => {
  state.queryDatasets
    .mockResolvedValueOnce({
      items: [{ id: "new-member", name: "Newly onboarded dataset" }],
    })
    .mockResolvedValueOnce({
      items: [{ id: "new-candidate", name: "Catalogue candidate" }],
    });
  render(<CustomCollectionPage />);

  await screen.findByText("Newly onboarded dataset");
  fireEvent.click(screen.getByRole("button", { name: "Edit Collection" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Datasets" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Catalogue candidate" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Add Selected (1)" }));
  expect(screen.getByText("Catalogue candidate")).toBeVisible();
  expect(state.addDataset).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() =>
    expect(state.addDataset).toHaveBeenCalledExactlyOnceWith(
      "current-collection",
      "new-candidate",
    ),
  );
});

test("a failed collection read displays an error instead of sample data", async () => {
  state.queryDatasets.mockRejectedValue(new Error("Forbidden"));
  render(<CustomCollectionPage />);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Failed to fetch dataset details",
  );
  expect(screen.queryByText("Newly onboarded dataset")).not.toBeInTheDocument();
});

test.each(["collection", "session"])(
  "a late result cannot populate a new %s",
  async (change) => {
    let resolveFirst: (value: unknown) => void = () => {};
    state.queryDatasets.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
    );
    const { rerender } = render(<CustomCollectionPage />);
    await waitFor(() => expect(state.queryDatasets).toHaveBeenCalledTimes(1));

    if (change === "collection") state.collectionId = "another-collection";
    else state.principal = "another-user";
    state.queryUserCollections.mockResolvedValue({
      items: [{ id: state.collectionId, datasets: [{ id: "active-member" }] }],
    });
    state.queryDatasets.mockResolvedValue({
      items: [{ id: "active-member", name: "Active dataset" }],
    });
    rerender(<CustomCollectionPage />);
    expect(await screen.findByText("Active dataset")).toBeVisible();

    await act(async () =>
      resolveFirst({ items: [{ id: "new-member", name: "Stale dataset" }] }),
    );
    expect(screen.queryByText("Stale dataset")).not.toBeInTheDocument();
  },
);
