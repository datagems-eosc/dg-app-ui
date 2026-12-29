import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Chat from "./Chat";

const router = { push: vi.fn(), replace: vi.fn() };
const api = {
  hasToken: true,
  sessionPrincipalId: "user",
  queryDatasets: async () => ({ items: [] }),
  searchInDataExplore: async () => ({ result: { entries: [] } }),
};
const collections = {
  apiCollections: [],
  collections: [],
  extraCollections: [],
  isLoading: false,
};

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/chat",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: (name: string) => name === "datasetRecommendation",
}));
vi.mock("@/hooks/useApi", () => ({ useApi: () => api }));
vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => collections,
}));
vi.mock("@/lib/scrollUtils", () => ({ scrollToBottom: vi.fn() }));

const proposalHistory = [
  {
    id: "question",
    kind: 0,
    data: { payload: { query: "average rainfall in Basel" } },
    createdAt: "2026-11-20T10:00:00Z",
  },
  {
    id: "proposal",
    kind: 1,
    data: {
      payload: [
        { dataset: { id: "ds-1", name: "Basel weather" } },
        { dataset: { id: "ds-2", name: "Basel rain" } },
      ],
    },
    createdAt: "2026-11-20T10:00:01Z",
  },
] as unknown as React.ComponentProps<typeof Chat>["initialMessages"];
const conversation = {
  conversationId: "conv-1",
  initialMessages: proposalHistory,
};

function StatefulChat({
  selectedDatasets = [],
  ...props
}: Partial<React.ComponentProps<typeof Chat>>) {
  const [selected, setSelected] = useState(selectedDatasets);
  return (
    <Chat
      {...props}
      selectedDatasets={selected}
      onSelectedDatasetsChange={setSelected}
    />
  );
}

const count = (name: string) => screen.findByRole("button", { name });

const isPanelOpen = () =>
  screen.getByRole("button", { name: "Close panel" }).closest("[inert]") ===
  null;

describe("Chat – selected count in the question box", () => {
  const width = window.innerWidth;
  beforeEach(() => {
    vi.clearAllMocks();
    window.innerWidth = 375;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });
  afterEach(() => {
    window.innerWidth = width;
  });

  it.each([
    ["new", [], "0 datasets selected"],
    ["new", ["ds-1"], "1 dataset selected"],
    ["continuing", ["ds-1", "ds-2", "ds-3"], "3 datasets selected"],
  ])("follows Collections in a %s chat with %j", async (chat, ids, name) => {
    render(
      <StatefulChat
        selectedDatasets={ids}
        {...(chat === "continuing" ? conversation : {})}
      />,
    );

    screen.getByRole("button", { name: "Collections" }).focus();
    await userEvent.tab();

    expect(await count(name)).toHaveFocus();
    expect(screen.queryByRole("button", { name: /\d Selected$/ })).toBeNull();
  });

  it.each(["{Enter}", " "])(
    "opens the panel with key %j and returns focus after closing it",
    async (key) => {
      render(<StatefulChat selectedDatasets={["ds-1"]} {...conversation} />);

      (await count("1 dataset selected")).focus();
      await userEvent.keyboard(key);

      expect(screen.getByRole("button", { name: "Close panel" })).toHaveFocus();
      expect(
        screen.queryByRole("button", { name: "1 dataset selected" }),
      ).toBeNull();

      await userEvent.keyboard("{Enter}");
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "1 dataset selected" }),
        ).toHaveFocus(),
      );
      expect(isPanelOpen()).toBe(false);
    },
  );

  it("leaves focus in the question box when the user moves there while the panel closes", async () => {
    render(<StatefulChat {...conversation} />);
    await userEvent.click(await count("0 datasets selected"));
    await userEvent.click(screen.getByRole("button", { name: "Close panel" }));
    await userEvent.click(screen.getByRole("textbox"));

    await count("0 datasets selected");

    expect(screen.getByRole("textbox")).toHaveFocus();
  });

  it("opens a dismissed explanation again from zero", async () => {
    const notice = "The selected datasets could not be loaded.";
    render(<StatefulChat selectionNotice={notice} />);
    expect(screen.getByText(notice)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Close panel" }));

    await userEvent.click(await count("0 datasets selected"));

    expect(screen.getByText(notice)).toBeVisible();
  });

  it("follows the rows of a proposal", async () => {
    render(
      <StatefulChat selectedDatasets={["ds-1", "ds-2"]} {...conversation} />,
    );
    await count("2 datasets selected");

    await userEvent.click(
      screen.getByRole("checkbox", { name: /Basel weather/ }),
    );
    await count("1 dataset selected");
    await userEvent.click(screen.getByRole("checkbox", { name: /Basel rain/ }));
    await count("0 datasets selected");
  });

  it("announces loading, not zero, until a restored selection is known", async () => {
    const restoring = { ...conversation, initialMessages: undefined };
    const chat = (props: Partial<React.ComponentProps<typeof Chat>>) => (
      <Chat
        selectedDatasets={[]}
        onSelectedDatasetsChange={vi.fn()}
        {...restoring}
        {...props}
      />
    );
    const view = render(chat({ isSelectionLoading: true }));

    const loading = await count("Selected datasets, loading");
    expect(screen.queryByRole("button", { name: /datasets? selected/ })).toBe(
      null,
    );
    loading.focus();
    await userEvent.keyboard("{Enter}");
    expect(isPanelOpen()).toBe(false);

    view.rerender(chat({ selectedDatasets: ["ds-1"] }));
    expect(await count("1 dataset selected")).toHaveFocus();
  });

  it("returns from Sources to the current selection", async () => {
    render(
      <StatefulChat selectedDatasets={["ds-1", "ds-2"]} {...conversation} />,
    );
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Answer from selected datasets",
      }),
    );
    const sources = await screen.findByRole("button", { name: /2 Sources/ });
    await userEvent.click(
      screen.getByRole("checkbox", { name: /Basel weather/ }),
    );
    await userEvent.click(sources);
    expect(
      screen.getByRole("heading", { name: "Sources (2)" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Close panel" }));

    await userEvent.click(await count("1 dataset selected"));

    expect(
      screen.getByRole("heading", { name: "Selected Datasets (1)" }),
    ).toBeInTheDocument();
  });

  it("opens a pinned selection without ways to change it", async () => {
    render(<StatefulChat selectedDatasets={["ds-1"]} hideCollectionActions />);

    await userEvent.click(await count("1 dataset selected"));

    expect(screen.getByText("ds-1")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /remove|deselect/i }),
    ).toBeNull();
  });
});
