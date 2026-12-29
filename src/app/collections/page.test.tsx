import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import MyCollections from "./page";

const state = vi.hoisted(() => ({
  principal: "alice",
  chat: vi.fn(),
  refresh: vi.fn(),
  error: null as { text: string } | null,
  collections: [
    {
      id: "mine",
      name: "Books",
      datasetCount: 7,
      datasets: [
        { id: "a", name: "Atlas" },
        { id: "b", name: "Annual" },
        { id: "c", name: "Encyclopaedia" },
      ],
    },
    { id: "empty", name: "Research", datasetCount: 2, datasets: [] },
  ],
}));
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({ sessionPrincipalId: state.principal }),
}));
vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/hooks/useChatWithDatasets", () => ({
  useChatWithDatasets: () => state.chat,
}));
vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => ({
    extraCollections: state.collections,
    managedError: state.error,
    refreshExtraCollections: state.refresh,
  }),
}));
afterEach(() => {
  state.principal = "alice";
  state.error = null;
  state.refresh.mockClear();
});
it("clears the collection search when the account changes", () => {
  const { rerender } = render(<MyCollections />);
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "Private" },
  });
  state.principal = "bob";
  rerender(<MyCollections />);
  expect(screen.getByRole("searchbox")).toHaveValue("");
});

it("announces the first-use state and links to the catalogue", () => {
  const collections = state.collections;
  state.collections = [];
  try {
    render(<MyCollections />);
    expect(screen.getByRole("status")).toHaveTextContent("No collections yet");
    expect(
      screen.getByRole("link", { name: "browse Datasets" }),
    ).toHaveAttribute("href", "/browse");
    expect(screen.queryByRole("searchbox")).toBeNull();
  } finally {
    state.collections = collections;
  }
});
it("offers retry instead of stale results on a failed list", () => {
  state.error = { text: "Failed to fetch collections" };
  render(<MyCollections />);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Couldn’t load your collections.",
  );
  expect(screen.queryByText("Books")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(state.refresh).toHaveBeenCalledOnce();
});
it("expands and collapses the remaining datasets without opening the collection", () => {
  render(<MyCollections />);
  const more = screen.getByRole("button", {
    name: "+1 more datasets in Books",
  });
  expect(more).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(more);
  expect(screen.getByText("Encyclopaedia")).toBeVisible();
  fireEvent.click(
    screen.getByRole("button", { name: "Show less, datasets in Books" }),
  );
  expect(screen.queryByText("Encyclopaedia")).toBeNull();
});
it("finds members beyond the preview and passes only visible IDs to Chat", () => {
  render(<MyCollections />);
  expect(screen.getByText("+1 more")).toBeVisible();
  expect(screen.getByText("0 datasets")).toBeVisible();
  expect(screen.queryByText("Encyclopaedia")).toBeNull();
  expect(
    screen.getByRole("button", { name: "Chat with it: Research" }),
  ).toBeDisabled();
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "encycl" } });
  expect(screen.getByText("Encyclopaedia")).toBeVisible();
  expect(screen.getByText("3 datasets")).toBeVisible();
  expect(screen.getByRole("link", { name: "Open Books" })).toHaveAttribute(
    "href",
    "/collections/custom/mine",
  );
  fireEvent.click(screen.getByRole("button", { name: "Chat with it: Books" }));
  expect(state.chat).toHaveBeenCalledWith(["a", "b", "c"]);
  fireEvent.change(search, { target: { value: "missing" } });
  expect(screen.getByText("No matching collections")).toBeVisible();
  expect(state.refresh).not.toHaveBeenCalled();
});
it("keeps unnamed members in the count without rendering a blank chip", () => {
  const members = state.collections[0].datasets;
  state.collections[0].datasets = [{ id: "a", name: "" }, ...members.slice(1)];
  try {
    render(<MyCollections />);
    expect(screen.getByText("3 datasets")).toBeVisible();
    expect(screen.getByText("Encyclopaedia")).toBeVisible();
  } finally {
    state.collections[0].datasets = members;
  }
});
