import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CHAT_SELECT_DISABLED_REASON } from "@/lib/chatSelection/permission";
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
vi.mock("../SelectedDatasetsPanel", () => ({ default: () => null }));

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
});
