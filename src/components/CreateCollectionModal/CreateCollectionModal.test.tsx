import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Profiler } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { CollectionsProvider } from "@/contexts/CollectionsContext";
import { gatewayErrorFromResponse } from "@/lib/gatewayError";
import { CORRELATION_ID, systemErrorBody } from "@/lib/gatewayError.fixtures";
import CreateCollectionModal from "./CreateCollectionModal";

const fixture = vi.hoisted(() => ({
  query: vi.fn(),
  add: vi.fn(),
  create: vi.fn(),
  push: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  principal: "alice",
  hasToken: true,
}));
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
    hasToken: fixture.hasToken,
    sessionPrincipalId: fixture.hasToken ? fixture.principal : null,
    queryCollections: async () => ({ items: [], count: 0 }),
    queryUserCollections: fixture.query,
    addDatasetToUserCollection: fixture.add,
    createUserCollection: fixture.create,
    datasetPermissions: {
      scope: {
        principalId: fixture.principal,
        gatewayOrigin: "https://gateway.test",
      },
    },
  }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: fixture.push }),
  usePathname: () => "/datasets/one",
}));
function Modal({
  visible = true,
  dataset = "one",
}: {
  visible?: boolean;
  dataset?: string;
}) {
  return (
    <CollectionsProvider>
      <CreateCollectionModal
        isVisible={visible}
        onClose={() => {}}
        selectedDatasets={[dataset]}
        datasets={[]}
      />
    </CollectionsProvider>
  );
}
beforeEach(() => {
  fixture.principal = "alice";
  fixture.hasToken = true;
  fixture.add.mockReset();
  fixture.push.mockClear();
  fixture.query.mockReset().mockResolvedValue({
    items: [
      {
        id: "favorites",
        name: "Favorites",
        permissions: ["EditCollection"],
        datasetCount: 0,
      },
      { id: "other", name: "Other", permissions: ["EditCollection"] },
    ],
    count: 2,
  });
});
it("loads a lightweight picker without refreshing the sidebar on open or tab changes", async () => {
  const { rerender } = render(<Modal visible={false} />);
  await waitFor(() => expect(fixture.query).toHaveBeenCalledTimes(1));
  rerender(<Modal />);
  expect(await screen.findByText("Favorites")).toBeInTheDocument();
  expect(screen.queryByText(/items$/)).not.toBeInTheDocument();
  expect(fixture.query).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "Create New" }));
  fireEvent.click(screen.getByRole("button", { name: "Add to existing" }));
  await screen.findByText("Favorites");
  expect(fixture.query).toHaveBeenCalledTimes(3);
  expect(
    fixture.query.mock.calls
      .slice(1)
      .every(
        ([p]) =>
          JSON.stringify(p.project.fields) ===
          JSON.stringify([
            "id",
            "name",
            "datasets.id",
            "permissions.editCollection",
          ]),
      ),
  ).toBe(true);
});
it.each(["dataset", "account"])(
  "invalidates a selected collection when %s scope changes",
  async (change) => {
    const { rerender } = render(<Modal />);
    await screen.findByText("Favorites");
    fireEvent.click(screen.getByText("Favorites"));
    expect(
      screen.getByRole("button", { name: "Add to Collection" }),
    ).toBeEnabled();
    if (change === "account") fixture.principal = "bob";
    rerender(<Modal dataset={change === "dataset" ? "two" : "one"} />);
    expect(
      screen.getByRole("button", { name: "Add to Collection" }),
    ).toBeDisabled();
    await screen.findByText("Favorites");
    expect(
      screen.getByRole("button", { name: "Add to Collection" }),
    ).toBeDisabled();
  },
);
it("shows a retryable failure without an empty state", async () => {
  fixture.query.mockRejectedValueOnce(new Error("offline"));
  render(<Modal />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "We couldn't load your collections.",
  );
  expect(
    screen.queryByText("No collections available."),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Favorites");
});
it("keeps the Gateway's reference of a failed collection list", async () => {
  fixture.query.mockRejectedValueOnce(
    gatewayErrorFromResponse(500, systemErrorBody()),
  );
  render(<Modal />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "We couldn't load your collections.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Show error details" }));
  expect(
    screen.getByRole("dialog", { name: "Error details" }),
  ).toHaveTextContent(`Reference: ${CORRELATION_ID}`);
});
it("preserves focus restoration and collection mutations", async () => {
  const onClose = vi.fn();
  const { rerender } = render(
    <>
      <button>Open collections</button>
      <CollectionsProvider>
        <CreateCollectionModal
          isVisible={false}
          onClose={onClose}
          selectedDatasets={["one"]}
          datasets={[]}
        />
      </CollectionsProvider>
    </>,
  );
  const trigger = screen.getByRole("button", { name: "Open collections" });
  trigger.focus();
  rerender(
    <>
      <button>Open collections</button>
      <CollectionsProvider>
        <CreateCollectionModal
          isVisible
          onClose={onClose}
          selectedDatasets={["one"]}
          datasets={[]}
        />
      </CollectionsProvider>
    </>,
  );
  await screen.findByText("Favorites");
  expect(
    screen.getByRole("button", { name: "Close collections" }),
  ).toHaveFocus();
  fireEvent.click(screen.getByText("Favorites"));
  fireEvent.click(screen.getByRole("button", { name: "Add to Collection" }));
  await waitFor(() =>
    expect(fixture.add).toHaveBeenCalledWith(
      "favorites",
      "one",
      expect.any(AbortSignal),
    ),
  );
  expect(onClose).toHaveBeenCalled();
  rerender(
    <>
      <button>Open collections</button>
      <CollectionsProvider>
        <CreateCollectionModal
          isVisible={false}
          onClose={onClose}
          selectedDatasets={["one"]}
          datasets={[]}
        />
      </CollectionsProvider>
    </>,
  );
  expect(trigger).toHaveFocus();
});

it("keeps the first collection choice when the picker becomes ready", async () => {
  let clicked = false;
  render(
    <Profiler
      id="picker"
      onRender={() => {
        if (clicked) return;
        const row = screen.queryByText("Favorites");
        if (!row) return;
        // Click as soon as the row exists, before the modal's passive effects run.
        clicked = true;
        row.click();
      }}
    >
      <Modal />
    </Profiler>,
  );

  await screen.findByText("Favorites");
  expect(clicked).toBe(true);
  const add = screen.getByRole("button", { name: "Add to Collection" });
  expect(add).toBeEnabled();
  fireEvent.click(add);
  await waitFor(() =>
    expect(fixture.add).toHaveBeenCalledWith(
      "favorites",
      "one",
      expect.any(AbortSignal),
    ),
  );
});

it("does not claim collections are empty before authenticated loading can start", () => {
  fixture.hasToken = false;
  render(<Modal />);
  expect(screen.getByText("Loading collections...")).toBeInTheDocument();
  expect(
    screen.queryByText("No collections available."),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Add to Collection" }),
  ).toBeDisabled();
});

function ReportingModal({ onDatasetsAdded }: { onDatasetsAdded: () => void }) {
  return (
    <CollectionsProvider>
      <CreateCollectionModal
        isVisible
        onClose={() => {}}
        onDatasetsAdded={onDatasetsAdded}
        selectedDatasets={["one"]}
        datasets={[]}
      />
    </CollectionsProvider>
  );
}

it("reports added datasets once the add succeeds", async () => {
  const onDatasetsAdded = vi.fn();
  render(<ReportingModal onDatasetsAdded={onDatasetsAdded} />);
  fireEvent.click(await screen.findByText("Favorites"));
  fireEvent.click(screen.getByRole("button", { name: "Add to Collection" }));

  await waitFor(() => expect(onDatasetsAdded).toHaveBeenCalledOnce());
  expect(fixture.add).toHaveBeenCalledWith(
    "favorites",
    "one",
    expect.any(AbortSignal),
  );
});

it("stays on the current page when closing a failed add to an existing collection", async () => {
  const onDatasetsAdded = vi.fn();
  fixture.add.mockRejectedValueOnce(new Error("offline"));
  render(<ReportingModal onDatasetsAdded={onDatasetsAdded} />);
  fireEvent.click(await screen.findByText("Favorites"));
  fireEvent.click(screen.getByRole("button", { name: "Add to Collection" }));

  await screen.findByRole("button", { name: "Try again" });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onDatasetsAdded).not.toHaveBeenCalled();
  expect(fixture.push).not.toHaveBeenCalled();
});

it("reports nothing when the modal is cancelled", async () => {
  const onDatasetsAdded = vi.fn();
  render(<ReportingModal onDatasetsAdded={onDatasetsAdded} />);
  await screen.findByText("Favorites");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  expect(onDatasetsAdded).not.toHaveBeenCalled();
});

it("clears a private draft when the account changes", async () => {
  const { rerender } = render(<Modal />);
  fireEvent.click(await screen.findByText("Create New"));
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Private" },
  });
  fixture.principal = "bob";
  rerender(<Modal />);
  expect(screen.getByRole("textbox")).toHaveValue("");
});

it("keeps a long pasted name editable and prevents an invalid create", () => {
  render(<Modal />);
  fireEvent.click(screen.getByRole("button", { name: "Create New" }));
  const field = screen.getByRole("textbox");
  const create = screen.getByRole("button", { name: "Create Collection" });
  fireEvent.change(field, { target: { value: "Ł".repeat(251) } });
  expect(create).toBeDisabled();
  expect(screen.getByText(/250 characters/)).toBeVisible();
  fireEvent.change(field, { target: { value: "Ł".repeat(250) } });
  expect(create).toBeEnabled();
});

it("refreshes the shared list without navigating after leaving during creation", async () => {
  fixture.push.mockClear();
  fixture.create.mockResolvedValueOnce({ id: "created" });
  const { rerender } = render(<Modal />);
  await screen.findByText("Other");
  fireEvent.click(screen.getByText("Create New"));
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Rivers" },
  });
  fixture.query.mockClear();
  fireEvent.click(screen.getByText("Create Collection"));
  rerender(<Modal visible={false} />);
  await waitFor(() => expect(fixture.query).toHaveBeenCalledOnce());
  expect(fixture.push).not.toHaveBeenCalled();
  expect(fixture.add).not.toHaveBeenCalled();
});

it("checks for an existing collection instead of offering a blind retry when the create response is lost", async () => {
  fixture.create
    .mockClear()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const close = vi.fn();
  render(
    <CollectionsProvider>
      <CreateCollectionModal
        isVisible
        onClose={close}
        selectedDatasets={[]}
        datasets={[]}
      />
    </CollectionsProvider>,
  );
  await waitFor(() => expect(fixture.query).toHaveBeenCalledOnce());
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Rivers" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create Collection" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(fixture.query).toHaveBeenCalledTimes(2);
  expect(fixture.error).toHaveBeenCalledWith(
    expect.stringContaining("Check My collections"),
  );
  expect(fixture.create).toHaveBeenCalledOnce();
});
it("reports added datasets after creating a collection with them", async () => {
  const onDatasetsAdded = vi.fn();
  fixture.create.mockResolvedValueOnce({ id: "new" });
  render(<ReportingModal onDatasetsAdded={onDatasetsAdded} />);
  fireEvent.click(screen.getByRole("button", { name: "Create New" }));
  const create = screen.getByRole("button", { name: "Create Collection" });
  expect(create).toBeDisabled();
  const field = screen.getByRole("textbox");
  expect(field).toHaveValue("");
  fireEvent.change(field, { target: { value: "Atlas" } });
  fireEvent.click(create);

  await waitFor(() => expect(onDatasetsAdded).toHaveBeenCalledOnce());
  expect(fixture.add).toHaveBeenCalledWith(
    "new",
    "one",
    expect.any(AbortSignal),
  );
});
it("skips existing members and retries only failed additions across destinations", async () => {
  fixture.query.mockResolvedValue({
    items: [
      {
        id: "a",
        name: "Full",
        permissions: ["EditCollection"],
        datasets: [{ id: "one" }, { id: "two" }],
      },
      {
        id: "b",
        name: "Partial",
        permissions: ["EditCollection"],
        datasets: [{ id: "one" }],
      },
      { id: "c", name: "Empty", permissions: ["EditCollection"] },
    ],
    count: 3,
  });
  const done = vi.fn();
  fixture.add.mockRejectedValueOnce(new Error("offline"));
  render(
    <CollectionsProvider>
      <CreateCollectionModal
        isVisible
        onClose={done}
        datasets={[]}
        selectedDatasets={["one", "two"]}
      />
    </CollectionsProvider>,
  );
  await screen.findByText("Added");
  expect(screen.getByText("1 already added")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Partial"));
  fireEvent.click(screen.getByText("Empty"));
  fireEvent.click(screen.getByRole("button", { name: "Add to Collection" }));
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(fixture.add.mock.calls.map((call) => call.slice(0, 2))).toEqual([
    ["b", "two"],
    ["c", "one"],
    ["c", "two"],
  ]);
  expect(
    screen.getByRole("dialog", { name: "Not all datasets added" }),
  ).toBeVisible();
  expect(screen.getByText("0 of 1 added")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t add: two");
  expect(done).not.toHaveBeenCalled();
  fireEvent.click(retry);
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(fixture.success).toHaveBeenLastCalledWith("2 collections updated.");
  expect(
    fixture.add.mock.calls.slice(3).map((call) => call.slice(0, 2)),
  ).toEqual([["b", "two"]]);
});
vi.mock("@/contexts/ErrorContext", () => ({
  useError: () => ({ showSuccess: fixture.success, showError: fixture.error }),
}));
it("does not resend a committed addition after losing the response", async () => {
  fixture.add.mockRejectedValueOnce(new TypeError("response lost"));
  const done = vi.fn();
  render(<ReportingModal onDatasetsAdded={done} />);
  fireEvent.click(await screen.findByText("Favorites"));
  fireEvent.click(screen.getByText("Add to Collection"));
  const retry = await screen.findByText("Try again");
  fixture.query.mockResolvedValue({
    count: 1,
    items: [
      {
        id: "favorites",
        name: "Favorites",
        permissions: ["EditCollection"],
        datasets: [{ id: "one" }],
      },
    ],
  });
  fireEvent.click(retry);
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(fixture.add).toHaveBeenCalledOnce();
});

async function createWithPartialFailure() {
  fixture.create.mockClear().mockResolvedValueOnce({ id: "created" });
  fixture.add.mockRejectedValueOnce(new Error("offline"));
  const done = vi.fn();
  render(
    <CollectionsProvider>
      <CreateCollectionModal
        isVisible
        onClose={done}
        datasets={[]}
        selectedDatasets={["a", "b"]}
      />
    </CollectionsProvider>,
  );
  fireEvent.click(screen.getByText("Create New"));
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Research" },
  });
  fireEvent.click(screen.getByText("Create Collection"));
  const retry = await screen.findByText("Try again");
  expect(
    screen.getByRole("dialog", { name: "Collection created" }),
  ).toBeVisible();
  expect(screen.getByText("Research")).toBeVisible();
  expect(screen.getByText("1 of 2 added")).toBeVisible();
  expect(screen.getByRole("button", { name: "Close" })).toBeEnabled();
  expect(fixture.push).not.toHaveBeenCalled();
  return { done, retry };
}

it("opens the new collection on Close without retrying failed additions", async () => {
  const { done } = await createWithPartialFailure();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(done).toHaveBeenCalledOnce();
  expect(fixture.add).toHaveBeenCalledTimes(2);
  expect(fixture.push).toHaveBeenCalledWith("/collections/custom/created");
});

it("keeps a created collection on partial failure and opens it after retry", async () => {
  const { done, retry } = await createWithPartialFailure();
  fixture.query.mockResolvedValue({
    count: 1,
    items: [
      {
        id: "created",
        name: "Research",
        permissions: ["EditCollection"],
        datasets: [{ id: "b" }],
      },
    ],
  });
  fireEvent.click(retry);
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(fixture.create).toHaveBeenCalledOnce();
  expect(fixture.add.mock.calls.map(([id, item]) => [id, item])).toEqual([
    ["created", "a"],
    ["created", "b"],
    ["created", "a"],
  ]);
  expect(fixture.push).toHaveBeenCalledWith("/collections/custom/created");
});
it.each([true, false])(
  "rechecks a 404 before continuing (destination missing: %s)",
  async (missing) => {
    render(
      <CollectionsProvider>
        <CreateCollectionModal
          isVisible
          onClose={() => {}}
          selectedDatasets={["a", "b"]}
          datasets={[]}
        />
      </CollectionsProvider>,
    );
    fireEvent.click(await screen.findByText("Favorites"));
    if (missing) fixture.query.mockResolvedValue({ items: [], count: 0 });
    fixture.add.mockRejectedValueOnce(gatewayErrorFromResponse(404, "{}"));
    fireEvent.click(screen.getByText("Add to Collection"));
    await screen.findByRole("alert");
    if (missing) {
      expect(screen.getByText("This collection is unavailable.")).toBeVisible();
      expect(screen.queryByText("Try again")).toBeNull();
      expect(fixture.add).toHaveBeenCalledOnce();
    } else {
      expect(screen.getByText("Try again")).toBeVisible();
      expect(fixture.add).toHaveBeenCalledTimes(2);
    }
  },
);

it("pauses an unverified destination when the 404 recheck fails", async () => {
  render(
    <CollectionsProvider>
      <CreateCollectionModal
        isVisible
        onClose={() => {}}
        selectedDatasets={["a", "b"]}
        datasets={[]}
      />
    </CollectionsProvider>,
  );
  fireEvent.click(await screen.findByText("Favorites"));
  fixture.query.mockRejectedValueOnce(new Error("offline"));
  fixture.add.mockRejectedValueOnce(gatewayErrorFromResponse(404, "{}"));
  fireEvent.click(screen.getByText("Add to Collection"));
  expect(await screen.findByText("Try again")).toBeEnabled();
  expect(fixture.add).toHaveBeenCalledOnce();
});

it("counts a confirmed member before blocking retry after losing edit access", async () => {
  fixture.add.mockRejectedValue(new Error("offline"));
  render(
    <CollectionsProvider>
      <CreateCollectionModal
        isVisible
        onClose={() => {}}
        selectedDatasets={["a", "b"]}
        datasets={[]}
      />
    </CollectionsProvider>,
  );
  fireEvent.click(await screen.findByText("Favorites"));
  fireEvent.click(screen.getByText("Add to Collection"));
  const retry = await screen.findByText("Try again");
  fixture.query.mockResolvedValue({
    count: 1,
    items: [
      {
        id: "favorites",
        name: "Favorites",
        permissions: [],
        datasets: [{ id: "a" }],
      },
    ],
  });
  fireEvent.click(retry);
  await screen.findByText("You can’t edit this collection.");
  expect(screen.getByText("1 of 2 added")).toBeVisible();
  expect(fixture.add).toHaveBeenCalledTimes(2);
});

it("explains lost edit access without repeating a denied destination", async () => {
  fixture.add.mockRejectedValueOnce(gatewayErrorFromResponse(403, "{}"));
  render(<Modal />);
  fireEvent.click(await screen.findByText("Favorites"));
  fireEvent.click(screen.getByText("Add to Collection"));
  expect(
    await screen.findByText("You can’t edit this collection."),
  ).toBeVisible();
  expect(
    screen.getByRole("dialog", { name: "Couldn’t add datasets" }),
  ).toBeVisible();
  expect(screen.queryByText("Try again")).toBeNull();
});
