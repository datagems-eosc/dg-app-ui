import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Profiler } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { CollectionsProvider } from "@/contexts/CollectionsContext";
import { gatewayErrorFromResponse } from "@/lib/gatewayError";
import {
  CORRELATION_ID,
  commonErrorBody,
  upstreamErrorCause,
} from "@/lib/gatewayError.fixtures";
import CreateCollectionModal from "./CreateCollectionModal";

const fixture = vi.hoisted(() => ({
  query: vi.fn(),
  add: vi.fn(),
  create: vi.fn(),
  principal: "alice",
  hasToken: true,
}));
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
    hasToken: fixture.hasToken,
    sessionPrincipalId: fixture.hasToken ? fixture.principal : null,
    queryCollections: async () => ({ items: [] }),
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
  useRouter: () => ({ push: vi.fn() }),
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
  fixture.query.mockReset().mockResolvedValue({
    items: [
      { id: "favorites", name: "Favorites", datasetCount: 0 },
      { id: "other", name: "Other" },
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
          JSON.stringify(p.project.fields) === JSON.stringify(["id", "name"]),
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
    gatewayErrorFromResponse(
      424,
      commonErrorBody({ causes: [upstreamErrorCause(500)] }),
    ),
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
    expect(fixture.add).toHaveBeenCalledWith("favorites", "one"),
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
    expect(fixture.add).toHaveBeenCalledWith("favorites", "one"),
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
  expect(fixture.add).toHaveBeenCalledWith("favorites", "one");
});

it("reports nothing when the add fails", async () => {
  const onDatasetsAdded = vi.fn();
  const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
  fixture.add.mockRejectedValueOnce(new Error("offline"));
  render(<ReportingModal onDatasetsAdded={onDatasetsAdded} />);
  fireEvent.click(await screen.findByText("Favorites"));
  fireEvent.click(screen.getByRole("button", { name: "Add to Collection" }));

  await waitFor(() => expect(alert).toHaveBeenCalled());
  expect(onDatasetsAdded).not.toHaveBeenCalled();
  alert.mockRestore();
});

it("reports nothing when the modal is cancelled", async () => {
  const onDatasetsAdded = vi.fn();
  render(<ReportingModal onDatasetsAdded={onDatasetsAdded} />);
  await screen.findByText("Favorites");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  expect(onDatasetsAdded).not.toHaveBeenCalled();
});

it("reports added datasets after creating a collection with them", async () => {
  const onDatasetsAdded = vi.fn();
  fixture.create.mockResolvedValueOnce({ id: "new" });
  render(<ReportingModal onDatasetsAdded={onDatasetsAdded} />);
  fireEvent.click(screen.getByRole("button", { name: "Create New" }));
  fireEvent.click(screen.getByRole("button", { name: "Create Collection" }));

  await waitFor(() => expect(onDatasetsAdded).toHaveBeenCalledOnce());
  expect(fixture.add).toHaveBeenCalledWith("new", "one");
});
