import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Browse from "./Browse";

const account = vi.hoisted(() => ({ id: "alice" }));
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
    sessionPrincipalId: account.id,
    hasToken: false,
    getCollectionGrants: vi.fn(),
    getFieldsOfScience: vi.fn(),
    getLicenses: vi.fn(),
  }),
}));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: () => false,
}));
vi.mock("@/contexts/DatasetContext", () => ({
  useDataset: () => ({ toggleFavorite: vi.fn(), isFavorite: () => false }),
}));
vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => ({
    apiCollections: [],
    extraCollections: [],
    refreshExtraCollections: vi.fn(),
    notifyCollectionModified: vi.fn(),
  }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/browse",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("./useDatasetSearchExamples", () => ({
  useDatasetSearchExamples: () => [],
}));
vi.mock("../CreateCollectionModal", () => ({
  default: ({
    isVisible,
    selectedDatasets,
    onClose,
    onDatasetsAdded,
  }: {
    isVisible: boolean;
    selectedDatasets: string[];
    onClose: () => void;
    onDatasetsAdded?: () => void;
  }) =>
    isVisible ? (
      <div role="dialog" aria-label="Collection modal">
        <span data-testid="modal-ids">{selectedDatasets.join(",")}</span>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onDatasetsAdded?.();
          }}
        >
          Finish adding
        </button>
      </div>
    ) : null,
}));
vi.mock("../SelectedDatasetsPanel", () => ({
  default: (props: {
    selectedDatasetIds: string[];
    onRemoveDataset: (id: string) => void;
    onAddToCollection?: () => void;
    onChatWithData?: () => void;
    onClose?: () => void;
    onDeselectAll?: () => void;
  }) => (
    <aside
      aria-label={props.onAddToCollection ? "Collection panel" : "Chat panel"}
    >
      <span data-testid="panel-ids">{props.selectedDatasetIds.join(",")}</span>
      {props.onChatWithData && (
        <button type="button" onClick={props.onChatWithData}>
          Chat with your data
        </button>
      )}
      {props.onAddToCollection && (
        <button type="button" onClick={props.onAddToCollection}>
          Add to collection
        </button>
      )}
      <button
        type="button"
        onClick={() => props.onRemoveDataset(props.selectedDatasetIds[0])}
      >
        Remove first
      </button>
      <button type="button" onClick={props.onDeselectAll}>
        Deselect All
      </button>
      <button type="button" onClick={props.onClose}>
        Close panel
      </button>
    </aside>
  ),
}));

const dataset = (id: string, title: string) => ({
  id,
  title,
  description: "",
  category: "Math" as const,
  size: "1 MB",
  lastUpdated: "2024-01-01",
  tags: [],
  permissions: ["searchdataset"],
});

const datasets = [dataset("a", "Rainfall"), dataset("b", "Census")];

const cardOf = (title: string) => {
  let node: HTMLElement | null = screen.getByText(title);
  while (node && !within(node).queryByRole("button", { name: /^Add(ed)?$/ })) {
    node = node.parentElement;
  }
  if (!node) throw new Error(`No card for ${title}`);
  return within(node);
};

const chatPanel = () =>
  screen.queryByRole("complementary", { name: "Chat panel" });
const collectionPanel = () =>
  screen.queryByRole("complementary", { name: "Collection panel" });
const idsIn = (panel: HTMLElement | null) =>
  within(panel as HTMLElement).getByTestId("panel-ids").textContent;

function Harness({
  initial = [],
  isModal = false,
  onSelection,
}: {
  initial?: string[];
  isModal?: boolean;
  onSelection?: (ids: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>(initial);
  const [showPanel, setShowPanel] = useState(false);
  return (
    <Browse
      datasets={datasets}
      title="Datasets"
      subtitle=""
      selectedDatasets={selected}
      onSelectedDatasetsChange={(ids) => {
        onSelection?.(ids);
        setSelected(ids);
      }}
      showSelectedPanel={showPanel}
      onReopenSidebar={() => setShowPanel(true)}
      onCloseSidebar={() => setShowPanel(false)}
      onChatWithData={vi.fn()}
      isModal={isModal}
    />
  );
}

describe("Browse – chat selection and collection list", () => {
  beforeEach(() => vi.clearAllMocks());

  it("Select opens the chat panel with Chat with your data only", async () => {
    render(<Harness />);

    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Select" }),
    );

    expect(idsIn(chatPanel())).toBe("a");
    expect(
      within(chatPanel() as HTMLElement).queryByRole("button", {
        name: "Add to collection",
      }),
    ).toBeNull();
    expect(collectionPanel()).toBeNull();
  });

  it("Add puts the dataset on the collection list, not in the chat selection, and opens no modal", async () => {
    const onSelection = vi.fn();
    render(<Harness onSelection={onSelection} />);

    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );

    const panel = collectionPanel();
    expect(idsIn(panel)).toBe("a");
    expect(
      within(panel as HTMLElement).queryByRole("button", {
        name: "Chat with your data",
      }),
    ).toBeNull();
    expect(onSelection).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      cardOf("Rainfall").getByRole("button", { name: "Added" }),
    ).toBeInTheDocument();
  });

  it("pressing Added takes the dataset off the list", async () => {
    render(<Harness />);
    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );
    await userEvent.click(
      cardOf("Census").getByRole("button", { name: "Add" }),
    );

    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Added" }),
    );

    expect(idsIn(collectionPanel())).toBe("b");
    expect(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    ).toBeInTheDocument();
  });

  it("discards the open collection dialog and queued datasets when the account changes", async () => {
    account.id = "alice";
    const { rerender } = render(<Harness />);
    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Add to collection" }),
    );
    expect(screen.getByTestId("modal-ids")).toHaveTextContent(/^a$/);
    account.id = "bob";
    rerender(<Harness />);
    expect(screen.queryByTestId("modal-ids")).toBeNull();
    expect(screen.queryByRole("button", { name: "1 to add" })).toBeNull();
  });

  it("the panel's Add to collection opens the modal for the collection list only", async () => {
    render(<Harness initial={["b"]} />);
    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Add to collection" }),
    );

    expect(screen.getByTestId("modal-ids")).toHaveTextContent(/^a$/);
  });

  it("after adding, the list empties and its panel closes; the chat selection stays", async () => {
    const onSelection = vi.fn();
    render(<Harness initial={["b"]} onSelection={onSelection} />);
    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Add to collection" }),
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Finish adding" }),
    );

    await waitFor(() => expect(collectionPanel()).toBeNull());
    expect(screen.queryByRole("button", { name: /to add$/ })).toBeNull();
    expect(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    ).toBeInTheDocument();
    expect(onSelection).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "1 Selected" }),
    ).toBeInTheDocument();
  });

  it("cancelling the modal keeps the list", async () => {
    render(<Harness />);
    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Add to collection" }),
    );

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(idsIn(collectionPanel())).toBe("a");
  });

  it("the collection panel removes one dataset or clears the list", async () => {
    render(<Harness />);
    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );
    await userEvent.click(
      cardOf("Census").getByRole("button", { name: "Add" }),
    );

    await userEvent.click(screen.getByRole("button", { name: "Remove first" }));
    expect(idsIn(collectionPanel())).toBe("b");

    await userEvent.click(screen.getByRole("button", { name: "Deselect All" }));
    expect(idsIn(collectionPanel())).toBe("");
  });

  it("a second counter shows the list and opens its panel, closing the chat panel", async () => {
    render(<Harness />);
    expect(screen.queryByRole("button", { name: /to add$/ })).toBeNull();
    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Close panel" }));
    await waitFor(() => expect(collectionPanel()).toBeNull());
    await userEvent.click(
      cardOf("Census").getByRole("button", { name: "Select" }),
    );
    expect(chatPanel()).not.toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "1 to add" }));

    expect(idsIn(collectionPanel())).toBe("a");
    await waitFor(() => expect(chatPanel()).toBeNull());
  });

  it("opening the chat panel closes the collection panel", async () => {
    render(<Harness />);
    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );

    await userEvent.click(
      cardOf("Census").getByRole("button", { name: "Select" }),
    );

    expect(idsIn(chatPanel())).toBe("b");
    await waitFor(() => expect(collectionPanel()).toBeNull());
  });

  it("makes room for the collection panel the way it does for the chat panel", async () => {
    const listClass = () =>
      (
        screen
          .getByText("Rainfall")
          .closest(".flex-1.transition-all") as HTMLElement
      ).className;
    render(<Harness />);
    const closed = listClass();
    await userEvent.click(
      cardOf("Census").getByRole("button", { name: "Select" }),
    );
    const withChat = listClass();
    expect(withChat).not.toBe(closed);
    await userEvent.click(screen.getByRole("button", { name: "Close panel" }));
    await waitFor(() => expect(chatPanel()).toBeNull());
    expect(listClass()).toBe(closed);

    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );
    expect(listClass()).toBe(withChat);

    await userEvent.click(screen.getByRole("button", { name: "Close panel" }));
    await waitFor(() => expect(collectionPanel()).toBeNull());
    expect(listClass()).toBe(closed);
  });

  it("in the Add datasets modal, Add opens the collection modal for that dataset", async () => {
    render(<Harness isModal />);

    await userEvent.click(
      cardOf("Census").getByRole("button", { name: "Add" }),
    );

    expect(screen.getByTestId("modal-ids")).toHaveTextContent(/^b$/);
    expect(collectionPanel()).toBeNull();
  });
});
