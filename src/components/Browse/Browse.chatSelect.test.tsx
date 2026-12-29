import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetGlobalPermissions } from "@/lib/chatSelection/globalPermissions";
import { CHAT_SELECT_DISABLED_REASON } from "@/lib/chatSelection/permission";
import AddDatasetsModal from "../AddDatasetsModal";
import Browse from "./Browse";

const principal = vi.hoisted(() => ({
  id: null as string | null,
  getPrincipalPermissions: vi.fn(),
}));

vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
    hasToken: false,
    sessionPrincipalId: principal.id,
    getPrincipalPermissions: principal.getPrincipalPermissions,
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
vi.mock("../SelectedDatasetsPanel", () => ({
  default: ({ notice }: { notice?: React.ReactNode }) => (
    <aside aria-label="Selected datasets">{notice}</aside>
  ),
}));

const dataset = (id: string, title: string, permissions?: string[]) => ({
  id,
  title,
  description: "",
  category: "Math" as const,
  size: "1 MB",
  lastUpdated: "2024-01-01",
  tags: [],
  permissions,
});

const datasets = [
  dataset("a", "Rainfall", ["searchdataset"]),
  dataset("b", "Census", ["browsedataset"]),
  dataset("c", "Soil"),
  dataset("d", "Air quality", ["browsedataset", "searchdataset"]),
];

const cardOf = (title: string) => {
  const heading = screen.getByText(title);
  let node: HTMLElement | null = heading;
  while (node && !within(node).queryByRole("button", { name: /select/i })) {
    node = node.parentElement;
  }
  if (!node) throw new Error(`No card for ${title}`);
  return node;
};

describe("Browse – Select for chat follows the search grant", () => {
  const onChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    forgetGlobalPermissions();
    principal.id = null;
  });

  const renderBrowse = (selected: string[] = []) =>
    render(
      <Browse
        datasets={datasets}
        title="Datasets"
        subtitle=""
        selectedDatasets={selected}
        onSelectedDatasetsChange={onChange}
      />,
    );

  it("enables Select for a dataset the user may search", () => {
    renderBrowse();

    expect(
      within(cardOf("Rainfall")).getByRole("button", { name: "Select" }),
    ).toBeEnabled();
  });

  it.each([
    ["browse-only", "Census"],
    ["without permission data", "Soil"],
  ])("disables Select with the reason for a %s dataset", (_label, title) => {
    renderBrowse();

    const select = within(cardOf(title)).getByRole("button", {
      name: "Select",
    });
    expect(select).toBeDisabled();
    expect(select).toHaveAccessibleDescription(CHAT_SELECT_DISABLED_REASON);
  });

  it("selects all only the datasets the user may search", async () => {
    renderBrowse(["a"]);

    await userEvent.click(
      screen.getByRole("button", { name: "Selected dataset actions" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Select All" }));

    expect(onChange).toHaveBeenLastCalledWith(["a", "d"]);
  });

  describe("Select All notice", () => {
    const SKIPPED =
      "2 datasets weren't selected because you can't search them.";

    function StatefulBrowse({
      initial,
      showSelectedPanel = false,
    }: {
      initial: string[];
      showSelectedPanel?: boolean;
    }) {
      const [selected, setSelected] = useState(initial);
      return (
        <Browse
          datasets={datasets}
          title="Datasets"
          subtitle=""
          showSelectedPanel={showSelectedPanel}
          selectedDatasets={selected}
          onSelectedDatasetsChange={setSelected}
        />
      );
    }

    const selectAllFromActions = async () => {
      await userEvent.click(
        screen.getByRole("button", { name: "Selected dataset actions" }),
      );
      await userEvent.click(screen.getByRole("button", { name: "Select All" }));
    };

    it("says how many listed datasets were skipped", async () => {
      render(<StatefulBrowse initial={["a"]} />);

      await selectAllFromActions();

      expect(await screen.findByText(SKIPPED)).toBeInTheDocument();
    });

    it("shows it in the Selected panel when the panel is open", async () => {
      render(<StatefulBrowse initial={["a"]} showSelectedPanel />);

      await selectAllFromActions();

      expect(
        await within(
          screen.getByRole("complementary", { name: "Selected datasets" }),
        ).findByText(SKIPPED),
      ).toBeInTheDocument();
      expect(screen.getAllByText(SKIPPED)).toHaveLength(1);
    });

    it("goes away when the selection changes", async () => {
      render(<StatefulBrowse initial={["a"]} />);
      await selectAllFromActions();
      await screen.findByText(SKIPPED);

      await userEvent.click(
        within(cardOf("Air quality")).getByRole("button", { name: /select/i }),
      );

      expect(screen.queryByText(SKIPPED)).not.toBeInTheDocument();
    });

    it("is not shown when every listed dataset was selected", async () => {
      principal.id = "user-1";
      principal.getPrincipalPermissions.mockResolvedValue(["SearchDataset"]);
      render(<StatefulBrowse initial={["a"]} />);
      await waitFor(() =>
        expect(
          within(cardOf("Soil")).getByRole("button", { name: "Select" }),
        ).toBeEnabled(),
      );

      await selectAllFromActions();

      expect(screen.queryByText(/weren't selected|wasn't selected/)).toBeNull();
    });
  });

  describe("with a global search permission", () => {
    beforeEach(() => {
      principal.id = "user-1";
      principal.getPrincipalPermissions.mockResolvedValue(["SearchDataset"]);
    });

    it("enables Select for datasets without own search grant", async () => {
      renderBrowse();

      for (const title of ["Census", "Soil"]) {
        await waitFor(() =>
          expect(
            within(cardOf(title)).getByRole("button", { name: "Select" }),
          ).toBeEnabled(),
        );
      }
    });

    it("selects all listed datasets", async () => {
      renderBrowse(["a"]);
      await waitFor(() =>
        expect(
          within(cardOf("Soil")).getByRole("button", { name: "Select" }),
        ).toBeEnabled(),
      );

      await userEvent.click(
        screen.getByRole("button", { name: "Selected dataset actions" }),
      );
      await userEvent.click(screen.getByRole("button", { name: "Select All" }));

      expect(onChange).toHaveBeenLastCalledWith(["a", "b", "c", "d"]);
    });

    it("keeps the per-dataset check when the global permissions fail", async () => {
      principal.getPrincipalPermissions.mockRejectedValue(new Error("down"));
      renderBrowse();
      await waitFor(() =>
        expect(principal.getPrincipalPermissions).toHaveBeenCalled(),
      );

      expect(
        within(cardOf("Soil")).getByRole("button", { name: "Select" }),
      ).toBeDisabled();
    });
  });
});

describe("Add datasets modal – Select follows what the modal adds to", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    forgetGlobalPermissions();
    principal.id = null;
  });

  it("lets a custom collection add a dataset the user can't search", async () => {
    const onRecordsSelected = vi.fn();
    render(
      <AddDatasetsModal
        isVisible
        onClose={vi.fn()}
        search={{ datasets, isLoading: false } as never}
        onRecordsSelected={onRecordsSelected}
      />,
    );

    const select = within(cardOf("Census")).getByRole("button", {
      name: "Select",
    });
    expect(select).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    expect(screen.queryByRole("button", { name: "0 Selected" })).toBeNull();
    await userEvent.click(select);
    await userEvent.click(
      screen.getByRole("button", { name: "Add Selected (1)" }),
    );

    expect(onRecordsSelected).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ id: "b" }),
    ]);
  });

  it("closes a custom collection's dialog on Escape", async () => {
    const onClose = vi.fn();
    render(
      <AddDatasetsModal
        isVisible
        onClose={onClose}
        search={{ datasets, isLoading: false } as never}
        onRecordsSelected={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("dialog", { name: "Add datasets" }),
    ).toContainElement(document.activeElement as HTMLElement);

    await userEvent.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps the search check when it adds to a chat", () => {
    render(
      <AddDatasetsModal
        isVisible
        onClose={vi.fn()}
        search={{ datasets, isLoading: false } as never}
        onRecordsSelected={vi.fn()}
        alreadyInChat={[]}
      />,
    );

    expect(
      within(cardOf("Census")).getByRole("button", { name: "Select" }),
    ).toBeDisabled();
  });
});
