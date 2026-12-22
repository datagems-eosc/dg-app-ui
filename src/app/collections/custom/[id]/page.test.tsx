import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { gatewayErrorFromResponse } from "@/lib/gatewayError";
import CustomCollectionPage from "./page";

const state = vi.hoisted(() => ({
  collectionId: "current-collection",
  principal: "current-user",
  authAvailability: "available",
  queryUserCollections: vi.fn(),
  queryDatasets: vi.fn(),
  push: vi.fn(),
  notify: vi.fn(),
  rename: vi.fn(),
  deleteCollection: vi.fn(),
  addDataset: vi.fn(),
  removeDataset: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: state.collectionId }),
  useRouter: () => ({ push: state.push }),
}));
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
    hasToken: Boolean(state.principal),
    authAvailability: state.authAvailability,
    sessionPrincipalId: state.principal || null,
    queryUserCollections: state.queryUserCollections,
    queryDatasets: state.queryDatasets,
    renameCollection: state.rename,
    deleteCollection: state.deleteCollection,
    addDatasetToUserCollection: state.addDataset,
    removeDatasetFromUserCollection: state.removeDataset,
  }),
}));
vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => ({
    collections: [],
    extraCollections: [{ id: state.collectionId, name: "My collection" }],

    notifyCollectionModified: state.notify,
  }),
}));
vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/Browse", () => ({
  default: ({
    datasets,
    error,
    collectionHeader,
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
    collectionHeader?: {
      heading: ReactNode;
      actions: ReactNode;
      chatAction: ReactNode;
    };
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
            <button
              type="button"
              onClick={() =>
                onSelectedDatasetsChange([...selectedDatasets, dataset.id])
              }
            >
              Select {dataset.title}
            </button>
          </div>
        ),
      )}
      {onBulkRemoveDatasets && (
        <button
          type="button"
          onClick={() => onBulkRemoveDatasets(selectedDatasets)}
        >
          Remove selected ({selectedDatasets.length})
        </button>
      )}
      {collectionHeader?.heading}
      {collectionHeader?.actions}
      {collectionHeader?.chatAction}
    </>
  ),
}));

beforeEach(() => {
  state.notify.mockClear();
  state.push.mockClear();
  state.collectionId = "current-collection";
  state.principal = "current-user";
  state.authAvailability = "available";
  state.addDataset.mockReset().mockResolvedValue({});
  state.removeDataset.mockReset().mockResolvedValue({});
  state.queryUserCollections.mockReset().mockResolvedValue({
    items: [
      {
        id: "current-collection",
        name: "Mine",
        code: "fixed",
        permissions: ["EditCollection", "DeleteCollection"],
        datasets: [{ id: "new-member" }],
      },
    ],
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
    expect.objectContaining({
      ids: ["current-collection"],
      contextRoles: ["dg_col-manage"],
      Order: { Items: ["+id"] },
      project: {
        fields: [
          "id",
          "code",
          "name",
          "datasets.id",
          "datasetCount",
          "permissions.editCollection",
          "permissions.deleteCollection",
        ],
      },
    }),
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
    items: [
      {
        id: state.collectionId,
        name: "Mine",
        permissions: ["EditCollection"],
        datasets: ids.map((id) => ({ id })),
      },
    ],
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

  fireEvent.click(screen.getByRole("button", { name: "Add datasets" }));

  expect(
    await screen.findByText("Picker Select needs search: false"),
  ).toBeInTheDocument();
  expect(screen.queryByText("List Select needs search: false")).toBeNull();
});

test("Add Selected immediately saves the dataset chosen from the authenticated catalogue", async () => {
  state.queryDatasets
    .mockResolvedValueOnce({
      items: [{ id: "new-member", name: "Newly onboarded dataset" }],
    })
    .mockResolvedValueOnce({
      items: [{ id: "new-candidate", name: "Catalogue candidate" }],
    });
  render(<CustomCollectionPage />);

  await screen.findByText("Newly onboarded dataset");
  fireEvent.click(screen.getByRole("button", { name: "Add datasets" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Catalogue candidate" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Add Selected (1)" }));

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
  fireEvent.click(screen.getByRole("button", { name: "Add datasets" }));
  fireEvent.click(await screen.findByRole("button", { name: "First result" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Search for second result" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Second result" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Selected (2)" }));

  await waitFor(() =>
    expect(state.addDataset.mock.calls).toEqual([
      [state.collectionId, "first", expect.any(AbortSignal)],
      [state.collectionId, "second", expect.any(AbortSignal)],
    ]),
  );
});

test.each(["navigation", "account change"])(
  "stops a batch save on %s and invalidates the original list",
  async (reason) => {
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
    const { rerender, unmount } = render(<CustomCollectionPage />);

    await screen.findByText("Current member");
    fireEvent.click(screen.getByRole("button", { name: "Add datasets" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "First candidate" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Second candidate" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Selected (2)" }));
    expect(state.addDataset).toHaveBeenCalledTimes(1);

    if (reason === "navigation") unmount();
    else {
      state.principal = "new-user";
      rerender(<CustomCollectionPage />);
    }
    await act(async () => finishAdd({}));

    expect(state.notify).toHaveBeenCalledOnce();
    expect(state.addDataset).toHaveBeenCalledTimes(1);
    expect(state.addDataset.mock.calls[0][2]?.aborted).toBe(true);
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
      items: [
        {
          id: state.collectionId,
          name: "Mine",
          permissions: ["EditCollection"],
          datasets: [{ id: "active-member" }],
        },
      ],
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
test("an editor can remove a member directly, and a failed removal restores it", async () => {
  state.queryUserCollections.mockResolvedValue({
    items: [
      {
        id: state.collectionId,
        name: "My collection",
        permissions: ["EditCollection"],
        datasets: [{ id: "new-member" }],
      },
    ],
  });
  state.removeDataset.mockRejectedValueOnce(new Error("denied"));
  render(<CustomCollectionPage />);
  fireEvent.click(await screen.findByText("Remove Newly onboarded dataset"));
  expect(screen.queryByText("Newly onboarded dataset")).toBeNull();
  expect(await screen.findByText("Newly onboarded dataset")).toBeVisible();
  expect(state.removeDataset).toHaveBeenCalledWith(
    state.collectionId,
    "new-member",
  );
  expect(screen.queryByText("Delete collection")).toBeNull();
});
vi.mock("@/contexts/ErrorContext", () => ({
  useError: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));
test.each(["rename", "delete", "remove"])(
  "refreshes the shared list when %s completes after leaving the page",
  async (operation) => {
    const { unmount } = render(<CustomCollectionPage />);
    await screen.findByText("Newly onboarded dataset");
    if (operation === "rename") {
      fireEvent.click(
        screen.getByRole("button", { name: "Rename collection" }),
      );
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: "Rivers" },
      });
      fireEvent.click(screen.getByText("Save"));
    } else if (operation === "delete") {
      fireEvent.click(screen.getByText("Delete collection"));
      fireEvent.click(screen.getByText("Delete"));
    } else {
      fireEvent.click(screen.getByText("Remove Newly onboarded dataset"));
    }
    unmount();
    await waitFor(() => expect(state.notify).toHaveBeenCalledOnce());
    expect(state.push).not.toHaveBeenCalled();
  },
);

test.each([403, 404])(
  "rechecks collection access after removal returns %i",
  async (status) => {
    state.removeDataset.mockRejectedValueOnce(
      gatewayErrorFromResponse(status, "{}"),
    );
    render(<CustomCollectionPage />);
    const remove = await screen.findByText("Remove Newly onboarded dataset");
    state.queryUserCollections.mockResolvedValue({
      items:
        status === 404
          ? []
          : [
              {
                id: state.collectionId,
                name: "Mine",
                permissions: [],
                datasets: [{ id: "new-member" }],
              },
            ],
    });
    fireEvent.click(remove);
    if (status === 404) await screen.findByRole("alert");
    else
      expect(await screen.findByText("Newly onboarded dataset")).toBeVisible();
    expect(state.notify).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText("Add datasets")).toBeNull());
    expect(screen.queryByText("Remove Newly onboarded dataset")).toBeNull();
  },
);

test("refreshes permissions after a rename is denied", async () => {
  state.rename.mockRejectedValueOnce(gatewayErrorFromResponse(403, "{}"));
  render(<CustomCollectionPage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Rename collection" }),
  );
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Rivers" },
  });
  state.queryUserCollections.mockResolvedValue({
    items: [
      {
        id: state.collectionId,
        name: "Mine",
        code: "fixed",
        permissions: [],
        datasets: [],
      },
    ],
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("heading", { name: "Mine" })).toBeVisible();
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "Delete collection" }),
    ).toBeNull(),
  );
  expect(
    screen.queryByRole("button", { name: "Rename collection" }),
  ).toBeNull();
});
test("does not submit an overlong name with Enter", async () => {
  state.rename.mockClear();
  render(<CustomCollectionPage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Rename collection" }),
  );
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: "A".repeat(251) } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(state.rename).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  expect(screen.getByText(/250 characters/)).toBeVisible();
});
test("renames with the original code and updates the heading", async () => {
  render(<CustomCollectionPage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Rename collection" }),
  );
  const name = screen.getByRole("textbox", { name: "Collection name" });
  fireEvent.change(name, { target: { value: "Rzeki" } });
  fireEvent.keyDown(name, { key: "Enter" });
  expect(await screen.findByRole("heading", { name: "Rzeki" })).toBeVisible();
  const pencil = screen.getByRole("button", { name: "Rename collection" });
  expect(pencil).toHaveFocus();
  fireEvent.click(pencil);
  expect(
    screen.queryByRole("button", {
      name: /Delete collection|Add datasets|Chat with this collection/,
    }),
  ).toBeNull();
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
  expect(
    screen.getByRole("button", { name: "Delete collection" }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Add datasets" })).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Rename collection" }),
  ).toHaveFocus();
  expect(state.rename).toHaveBeenCalledWith(
    state.collectionId,
    "Rzeki",
    "fixed",
  );
});
test("a missing collection links back without offering a dataset retry", async () => {
  state.queryUserCollections.mockResolvedValue({ items: [] });
  render(<CustomCollectionPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This collection is unavailable.",
  );
  expect(screen.getByRole("link", { name: "My collections" })).toHaveAttribute(
    "href",
    "/collections",
  );
  expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
});
test("deleting an already removed collection refreshes the missing page", async () => {
  state.deleteCollection.mockRejectedValueOnce(
    gatewayErrorFromResponse(404, "{}"),
  );
  render(<CustomCollectionPage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Delete collection" }),
  );
  state.queryUserCollections.mockResolvedValue({ items: [] });
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This collection is unavailable.",
  );
  expect(
    screen.queryByRole("button", { name: "Delete collection" }),
  ).toBeNull();
});
test("deletion requires confirmation and returns to the list", async () => {
  state.deleteCollection.mockClear();
  render(<CustomCollectionPage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Delete collection" }),
  );
  expect(state.deleteCollection).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(state.push).toHaveBeenCalledWith("/collections"));
  expect(state.deleteCollection).toHaveBeenCalledWith(state.collectionId);
});
test("keeps the catalogue open and retries only unresolved members", async () => {
  const candidate = { id: "candidate", name: "Atlas" };
  const other = { id: "other", name: "Corpus" };
  state.queryDatasets
    .mockResolvedValueOnce({ items: [{ id: "new-member", name: "Current" }] })
    .mockResolvedValueOnce({ items: [candidate, other] });
  state.addDataset.mockRejectedValueOnce(new Error("offline"));
  render(<CustomCollectionPage />);
  fireEvent.click(await screen.findByText("Add datasets"));
  fireEvent.click(await screen.findByRole("button", { name: "Atlas" }));
  fireEvent.click(screen.getByRole("button", { name: "Corpus" }));
  fireEvent.click(screen.getByText("Add Selected (2)"));
  const retry = await screen.findByRole("button", { name: /Try again/ });
  expect(screen.getByRole("button", { name: "Corpus" })).toBeVisible();
  await waitFor(() => expect(retry).toBeEnabled());
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.addDataset.mock.calls.map((call) => call[1])).toEqual([
    "candidate",
    "other",
    "candidate",
  ]);
});
test("keeps a failed selection through a failed refresh, then skips a confirmed write", async () => {
  const candidate = { id: "candidate", name: "Atlas" };
  state.queryUserCollections
    .mockResolvedValueOnce({
      items: [
        {
          id: state.collectionId,
          name: "Mine",
          permissions: ["EditCollection"],
          datasets: [],
        },
      ],
    })
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({
      items: [
        {
          id: state.collectionId,
          name: "Mine",
          permissions: ["EditCollection"],
          datasets: [candidate],
        },
      ],
    });
  state.queryDatasets.mockResolvedValue({ items: [candidate] });
  state.addDataset.mockRejectedValueOnce(new Error("response lost"));
  render(<CustomCollectionPage />);
  fireEvent.click(await screen.findByText("Add datasets"));
  fireEvent.click(await screen.findByRole("button", { name: "Atlas" }));
  fireEvent.click(screen.getByText("Add Selected (1)"));
  fireEvent.click(
    await screen.findByRole("button", { name: "Retry loading datasets" }),
  );
  const retry = await screen.findByRole("button", { name: "Try again" });
  await waitFor(() => expect(retry).toBeEnabled());
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.addDataset).toHaveBeenCalledOnce();
  expect(screen.getByText("Remove Atlas")).toBeVisible();
});
function loadTwoMembers() {
  const items = [
    { id: "one", name: "Atlas" },
    { id: "two", name: "Corpus" },
  ];
  state.queryUserCollections.mockResolvedValue({
    items: [
      {
        id: state.collectionId,
        name: "Mine",
        permissions: ["EditCollection"],
        datasets: items,
      },
    ],
  });
  state.queryDatasets.mockResolvedValue({ items });
}

test("keeps the next remove button in place without submitting twice", async () => {
  loadTwoMembers();
  render(<CustomCollectionPage />);
  fireEvent.click(await screen.findByText("Remove Atlas"));
  expect(screen.queryByText("Atlas")).toBeNull();
  fireEvent.click(screen.getByText("Remove Corpus"));
  expect(state.removeDataset).toHaveBeenCalledOnce();
  await screen.findByText("Remove selected (0)");
});

test("keeps only unsuccessful removals selected and restores them in place", async () => {
  loadTwoMembers();
  state.removeDataset.mockRejectedValueOnce(new Error("offline"));
  render(<CustomCollectionPage />);
  fireEvent.click(await screen.findByText("Select Atlas"));
  fireEvent.click(screen.getByText("Select Corpus"));
  fireEvent.click(screen.getByText("Remove selected (2)"));
  fireEvent.click(await screen.findByText("Remove selected (1)"));
  await waitFor(() =>
    expect(screen.getByText("Remove selected (0)")).toBeEnabled(),
  );
  expect(state.removeDataset.mock.calls.map((call) => call[1])).toEqual([
    "one",
    "two",
    "one",
  ]);
});
test("without projected grants, only the visible count and read actions remain", async () => {
  state.queryUserCollections.mockResolvedValue({
    items: [
      {
        id: state.collectionId,
        name: "Mine",
        code: "mine",
        datasetCount: 4,
        datasets: [{ id: "new-member" }],
      },
    ],
  });
  render(<CustomCollectionPage />);
  expect(await screen.findByText("1 dataset · 3 unavailable")).toBeVisible();
  expect(
    screen.queryByRole("button", {
      name: /^Remove|^Delete|^Rename|^Add datasets/,
    }),
  ).toBeNull();
  expect(screen.getByText("Chat with this collection")).toBeEnabled();
});
