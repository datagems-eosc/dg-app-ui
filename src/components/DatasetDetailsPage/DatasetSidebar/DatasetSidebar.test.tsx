import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { stubLayout } from "@/components/ui/__testing__/layout";
import type { DatasetPlus } from "@/data/dataset";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: () => false,
}));
vi.mock("@/components/CreateCollectionModal", () => ({
  default: ({ isVisible }: { isVisible: boolean }) =>
    isVisible ? <div role="dialog" aria-label="Add to collection" /> : null,
}));

import DatasetSidebar from "./DatasetSidebar";

const dataset: DatasetPlus = {
  id: "ds-1",
  title: "Algebra problems",
  category: "Math",
  description: "",
  size: "",
  lastUpdated: "",
  tags: [],
  license: "CC0 1.0",
  url: "https://example.org",
  language: "en",
  country: "GR",
  citation: "Doe (2020)",
  collections: [{ id: "c1", name: "Math", code: "math" }],
};

afterEach(() => vi.restoreAllMocks());

const renderSidebar = (
  permissions: string[] | undefined,
  collections = dataset.collections,
) =>
  render(
    <DatasetSidebar
      dataset={{ ...dataset, collections }}
      sharing="unknown"
      permissions={permissions}
      hasBrowsePermission
      hasEditPermission={false}
      hasDownloadPermission={false}
      hasManagePermission={permissions?.includes("Manage") ?? false}
    />,
  );

it("holds only Your permissions and Collections, in that order", () => {
  renderSidebar(["Browse"]);
  expect(
    screen.getAllByRole("heading").map((heading) => heading.textContent),
  ).toEqual(["Your permissions", "Collections"]);
  for (const moved of ["CC0 1.0", "Doe (2020)", "EN", "GR"])
    expect(screen.queryByText(moved)).not.toBeInTheDocument();
});

it("offers Manage only with the manage permission", () => {
  const { unmount } = renderSidebar(["Browse"]);
  expect(
    screen.queryByRole("button", { name: "Manage" }),
  ).not.toBeInTheDocument();
  unmount();
  renderSidebar(["Browse", "Manage"]);
  expect(screen.getByRole("button", { name: "Manage" })).toBeInTheDocument();
});

it("opens Add to collection", () => {
  renderSidebar(["Browse"]);
  fireEvent.click(screen.getByRole("button", { name: "Add to collection" }));
  expect(
    screen.getByRole("dialog", { name: "Add to collection" }),
  ).toBeInTheDocument();
});

it("shows same-named memberships separately and counts them when folding", () => {
  stubLayout({ width: 280 });
  const names = [
    "My Collection 1",
    "My Collection 1",
    "Collection 2",
    "Collection 3",
    "Collection 4",
  ];
  renderSidebar(
    ["Browse"],
    names.map((name, index) => ({ id: `c${index}`, name, code: `c${index}` })),
  );

  const list = within(screen.getByRole("list", { name: "Collections" }));
  expect(list.getAllByText("My Collection 1")).toHaveLength(2);
  fireEvent.click(list.getByRole("button", { name: "+2 more collections" }));
  expect(
    list
      .getAllByRole("listitem")
      .slice(0, -1)
      .map((item) => item.textContent),
  ).toEqual(names);
});
