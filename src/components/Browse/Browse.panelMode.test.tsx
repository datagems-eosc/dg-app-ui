import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Browse from "./Browse";

vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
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
  }: {
    isVisible: boolean;
    selectedDatasets: string[];
  }) =>
    isVisible ? (
      <div role="dialog" aria-label="Collection modal">
        {selectedDatasets.join(",")}
      </div>
    ) : null,
}));
// The stub shows which footer action the panel was given.
vi.mock("../SelectedDatasetsPanel", () => ({
  default: (props: {
    onAddToCollection?: () => void;
    onChatWithData?: () => void;
    onClose?: () => void;
  }) => (
    <aside aria-label="Selected datasets">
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
  while (node && !within(node).queryByRole("button", { name: "Add" })) {
    node = node.parentElement;
  }
  if (!node) throw new Error(`No card for ${title}`);
  return within(node);
};

const panel = () =>
  screen.queryByRole("complementary", { name: "Selected datasets" });

function Harness({
  initial = [],
  onAddToCollection = vi.fn(),
  withPageAdd = true,
  onSelection,
}: {
  initial?: string[];
  onAddToCollection?: () => void;
  withPageAdd?: boolean;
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
      onAddToCollection={withPageAdd ? onAddToCollection : undefined}
    />
  );
}

describe("Browse – Select and Add open the panel with one action", () => {
  beforeEach(() => vi.clearAllMocks());

  it("Select opens the panel for chat only", async () => {
    render(<Harness />);

    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Select" }),
    );

    const aside = within(panel() as HTMLElement);
    expect(
      aside.getByRole("button", { name: "Chat with your data" }),
    ).toBeInTheDocument();
    expect(
      aside.queryByRole("button", { name: "Add to collection" }),
    ).toBeNull();
  });

  it("Add selects the dataset and opens the panel for a collection, without the modal", async () => {
    const onSelection = vi.fn();
    render(<Harness onSelection={onSelection} />);

    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );

    expect(onSelection).toHaveBeenLastCalledWith(["a"]);
    const aside = within(panel() as HTMLElement);
    expect(
      aside.getByRole("button", { name: "Add to collection" }),
    ).toBeInTheDocument();
    expect(
      aside.queryByRole("button", { name: "Chat with your data" }),
    ).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("only the panel's Add to collection runs the page action", async () => {
    const onAddToCollection = vi.fn();
    render(<Harness onAddToCollection={onAddToCollection} />);

    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );
    expect(onAddToCollection).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Add to collection" }),
    );

    expect(onAddToCollection).toHaveBeenCalledOnce();
  });

  it("Add on a selected dataset keeps it once", async () => {
    const onSelection = vi.fn();
    render(<Harness initial={["a"]} onSelection={onSelection} />);

    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );

    expect(onSelection).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Add to collection" }),
    ).toBeInTheDocument();
  });

  it("Select on another card switches the panel back to chat", async () => {
    const onSelection = vi.fn();
    render(<Harness onSelection={onSelection} />);

    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );
    await userEvent.click(
      cardOf("Census").getByRole("button", { name: "Select" }),
    );

    expect(onSelection).toHaveBeenLastCalledWith(["a", "b"]);
    expect(
      screen.getByRole("button", { name: "Chat with your data" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add to collection" }),
    ).toBeNull();
  });

  it("the Selected button opens the panel for chat", async () => {
    render(<Harness />);
    await userEvent.click(
      cardOf("Rainfall").getByRole("button", { name: "Add" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Close panel" }));
    await waitFor(() => expect(panel()).toBeNull());

    await userEvent.click(screen.getByRole("button", { name: "1 Selected" }));

    expect(
      screen.getByRole("button", { name: "Chat with your data" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add to collection" }),
    ).toBeNull();
  });

  it("without a page action, Add still opens the modal for that dataset", async () => {
    const onSelection = vi.fn();
    render(<Harness withPageAdd={false} onSelection={onSelection} />);

    await userEvent.click(
      cardOf("Census").getByRole("button", { name: "Add" }),
    );

    expect(
      screen.getByRole("dialog", { name: "Collection modal" }),
    ).toHaveTextContent("b");
    expect(onSelection).not.toHaveBeenCalled();
  });
});
