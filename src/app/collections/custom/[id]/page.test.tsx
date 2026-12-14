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
  authAvailability: "available",
  queryUserCollections: vi.fn(),
  queryDatasets: vi.fn(),
  addDataset: vi.fn(),
  removeDataset: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: state.collectionId }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
    hasToken: Boolean(state.principal),
    authAvailability: state.authAvailability,
    sessionPrincipalId: state.principal || null,
    queryUserCollections: state.queryUserCollections,
    queryDatasets: state.queryDatasets,
    addDatasetToUserCollection: state.addDataset,
    removeDatasetFromUserCollection: state.removeDataset,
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
vi.mock("@/components/Browse", () => ({
  default: ({
    datasets,
    error,
    customActionButtons,
    isModal,
    onSelectedDatasetsChange,
    onRemoveDataset,
    onBulkRemoveDatasets,
    onSearchTermSubmit,
    selectedDatasets = [],
    selectsForChat = true,
  }: {
    datasets: { id: string; title: string }[];
    error?: { text: string } | null;
    isModal?: boolean;
    onSelectedDatasetsChange: (ids: string[]) => void;
    onRemoveDataset?: (id: string) => void;
    onBulkRemoveDatasets?: (ids: string[]) => void;
    onSearchTermSubmit?: (value: string) => void;
    selectedDatasets?: string[];
    selectsForChat?: boolean;
    customActionButtons?: {
      label: string;
      onClick: () => void;
      disabled?: boolean;
    }[];
  }) => (
    <>
      <p>
        {isModal ? "Picker" : "List"} Select needs search:{" "}
        {String(selectsForChat)}
      </p>
      {error && <p role="alert">{error.text}</p>}
      {isModal && onSearchTermSubmit && (
        <button
          type="button"
          onClick={() => onSearchTermSubmit("second result")}
        >
          Search for second result
        </button>
      )}
      {datasets.map((dataset) =>
        isModal ? (
          <button
            key={dataset.id}
            type="button"
            onClick={() =>
              onSelectedDatasetsChange([...selectedDatasets, dataset.id])
            }
          >
            {dataset.title}
          </button>
        ) : (
          <div key={dataset.id}>
            <p>{dataset.title}</p>
            {onRemoveDataset && (
              <button type="button" onClick={() => onRemoveDataset(dataset.id)}>
                Remove {dataset.title}
              </button>
            )}
            {onRemoveDataset && onBulkRemoveDatasets && (
              <button
                type="button"
                onClick={() => onBulkRemoveDatasets([dataset.id])}
              >
                Bulk remove {dataset.title}
              </button>
            )}
          </div>
        ),
      )}
      {customActionButtons?.map(({ label, onClick, disabled }) => (
        <button key={label} type="button" onClick={onClick} disabled={disabled}>
          {label}
        </button>
      ))}
    </>
  ),
}));

beforeEach(() => {
  state.collectionId = "current-collection";
  state.principal = "current-user";
  state.authAvailability = "available";
  state.addDataset.mockReset().mockResolvedValue({});
  state.removeDataset.mockReset().mockResolvedValue({});
  state.queryUserCollections.mockReset().mockResolvedValue({
    items: [{ id: "current-collection", datasets: [{ id: "new-member" }] }],
  });
  state.queryDatasets.mockReset().mockResolvedValue({
    items: [{ id: "new-member", name: "Newly onboarded dataset" }],
  });
});

test.each([
  ["loading", "status", "Loading your session…"],
  ["session-error", "alert", "Sign in again to view this collection."],
])(
  "shows session feedback while auth is %s without reading the collection",
  (status, role, message) => {
    state.principal = "";
    state.authAvailability = status;
    render(<CustomCollectionPage />);

    expect(screen.getByRole(role)).toHaveTextContent(message);
    expect(state.queryUserCollections).not.toHaveBeenCalled();
  },
);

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

test("Select on the collection needs a search grant; its dataset picker does not", async () => {
  render(<CustomCollectionPage />);
  await screen.findByText("Newly onboarded dataset");
  expect(
    screen.getByText("List Select needs search: true"),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Edit Collection" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Datasets" }));

  expect(
    await screen.findByText("Picker Select needs search: false"),
  ).toBeInTheDocument();
  expect(screen.queryByText("List Select needs search: false")).toBeNull();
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
      expect.any(AbortSignal),
    ),
  );
});

test("saves selected datasets from two different catalogue searches", async () => {
  state.queryDatasets
    .mockResolvedValueOnce({
      items: [{ id: "new-member", name: "Current member" }],
    })
    .mockResolvedValueOnce({ items: [{ id: "first", name: "First result" }] })
    .mockResolvedValueOnce({
      items: [{ id: "second", name: "Second result" }],
    });
  render(<CustomCollectionPage />);

  await screen.findByText("Current member");
  fireEvent.click(screen.getByRole("button", { name: "Edit Collection" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Datasets" }));
  fireEvent.click(await screen.findByRole("button", { name: "First result" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Search for second result" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Second result" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Selected (2)" }));
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

  await waitFor(() =>
    expect(state.addDataset.mock.calls).toEqual([
      [state.collectionId, "first", expect.any(AbortSignal)],
      [state.collectionId, "second", expect.any(AbortSignal)],
    ]),
  );
});

test("waits for removal and refreshed membership before letting a member be added back", async () => {
  let finishRemoval: () => void = () => {};
  let finishRefresh: (value: unknown) => void = () => {};
  state.removeDataset.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finishRemoval = resolve;
    }),
  );
  render(<CustomCollectionPage />);

  await screen.findByText("Newly onboarded dataset");
  fireEvent.click(screen.getByRole("button", { name: "Edit Collection" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Remove Newly onboarded dataset" }),
  );
  expect(screen.getByRole("button", { name: "Add Datasets" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Save Changes" })).toBeDisabled();

  state.queryUserCollections.mockReturnValueOnce(
    new Promise((resolve) => {
      finishRefresh = resolve;
    }),
  );
  await act(async () => finishRemoval());
  expect(screen.getByRole("button", { name: "Add Datasets" })).toBeDisabled();

  await act(async () =>
    finishRefresh({ items: [{ id: state.collectionId, datasets: [] }] }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Add Datasets" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Newly onboarded dataset" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Add Selected (1)" }));
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() =>
    expect(state.addDataset).toHaveBeenCalledExactlyOnceWith(
      state.collectionId,
      "new-member",
      expect.any(AbortSignal),
    ),
  );
});

test("retries a failed membership refresh without losing the staged additions", async () => {
  state.queryDatasets
    .mockResolvedValueOnce({
      items: [{ id: "new-member", name: "Current member" }],
    })
    .mockResolvedValueOnce({
      items: [{ id: "candidate", name: "Catalogue candidate" }],
    });
  state.addDataset.mockRejectedValueOnce(new Error("Try again"));
  render(<CustomCollectionPage />);

  await screen.findByText("Current member");
  fireEvent.click(screen.getByRole("button", { name: "Edit Collection" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Datasets" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Catalogue candidate" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Add Selected (1)" }));
  state.queryUserCollections.mockRejectedValueOnce(
    new Error("Read unavailable"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

  fireEvent.click(
    await screen.findByRole("button", { name: "Retry loading datasets" }),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

  await waitFor(() => expect(state.addDataset).toHaveBeenCalledTimes(2));
  expect(state.addDataset).toHaveBeenLastCalledWith(
    state.collectionId,
    "candidate",
    expect.any(AbortSignal),
  );
});

test("stops a batch save when the session changes", async () => {
  let finishAdd: (value: unknown) => void = () => {};
  state.addDataset.mockReturnValueOnce(
    new Promise((resolve) => {
      finishAdd = resolve;
    }),
  );
  state.queryDatasets
    .mockResolvedValueOnce({
      items: [{ id: "new-member", name: "Current member" }],
    })
    .mockResolvedValueOnce({
      items: [
        { id: "first", name: "First candidate" },
        { id: "second", name: "Second candidate" },
      ],
    });
  const { rerender } = render(<CustomCollectionPage />);

  await screen.findByText("Current member");
  fireEvent.click(screen.getByRole("button", { name: "Edit Collection" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Datasets" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "First candidate" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Second candidate" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Selected (2)" }));
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  expect(state.addDataset).toHaveBeenCalledTimes(1);

  state.principal = "new-user";
  rerender(<CustomCollectionPage />);
  await act(async () => finishAdd({}));

  expect(state.addDataset).toHaveBeenCalledTimes(1);
  expect(state.addDataset.mock.calls[0][2]?.aborted).toBe(true);
});

test.each(["Remove", "Bulk remove"])(
  "%s uses confirmed membership when a saved addition lost its response",
  async (removeAction) => {
    const member = { id: "new-member", name: "Current member" };
    const candidate = { id: "candidate", name: "Catalogue candidate" };
    state.queryUserCollections
      .mockResolvedValueOnce({
        items: [{ id: state.collectionId, datasets: [member] }],
      })
      .mockResolvedValueOnce({
        items: [{ id: state.collectionId, datasets: [member, candidate] }],
      });
    state.queryDatasets
      .mockResolvedValue({ items: [member] })
      .mockResolvedValueOnce({ items: [member] })
      .mockResolvedValueOnce({ items: [candidate] })
      .mockResolvedValueOnce({ items: [member, candidate] });
    state.addDataset.mockRejectedValueOnce(new Error("Response lost"));
    render(<CustomCollectionPage />);

    await screen.findByText("Current member");
    fireEvent.click(screen.getByRole("button", { name: "Edit Collection" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Datasets" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Catalogue candidate" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add Selected (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(state.queryUserCollections).toHaveBeenCalledTimes(2),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Save Changes" }),
      ).toBeEnabled(),
    );
    expect(screen.getAllByText("Catalogue candidate")).toHaveLength(1);
    fireEvent.click(
      screen.getByRole("button", {
        name: `${removeAction} Catalogue candidate`,
      }),
    );

    await waitFor(() =>
      expect(state.removeDataset).toHaveBeenCalledExactlyOnceWith(
        state.collectionId,
        candidate.id,
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Catalogue candidate")).not.toBeInTheDocument();
  },
);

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
