import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetGlobalPermissions } from "@/lib/chatSelection/globalPermissions";
import { gatewayErrorFromResponse } from "@/lib/gatewayError";
import {
  CORRELATION_ID,
  upstreamFailureBody,
} from "@/lib/gatewayError.fixtures";
import ChatDatasetPicker from "./ChatDatasetPicker";

const api = vi.hoisted(() => ({
  hasToken: true,
  sessionPrincipalId: null as string | null,
  queryDatasets: vi.fn(),
  queryUserCollections: vi.fn(),
  searchCrossDataset: vi.fn(),
  getPrincipalPermissions: vi.fn(),
  getFieldsOfScience: vi.fn(),
  getLicenses: vi.fn(),
}));

vi.mock("@/hooks/useApi", () => ({ useApi: () => ({ ...api }) }));
vi.mock("@/lib/logger", () => ({
  default: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
  logApiError: vi.fn(),
  logDebug: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
}));
const flags = vi.hoisted(() => ({ enabled: [] as string[] }));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: (id: string) => flags.enabled.includes(id),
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
  usePathname: () => "/chat",
  useSearchParams: () => new URLSearchParams(),
}));

const usable = (id: string, name: string) => ({
  id,
  name,
  permissions: ["searchdataset"],
});
const browseOnly = (id: string, name: string) => ({
  id,
  name,
  permissions: ["browsedataset"],
});
const page = (items: unknown[], count = items.length) => ({ items, count });

const renderPicker = (
  props: Partial<React.ComponentProps<typeof ChatDatasetPicker>> = {},
) => {
  const onAdd = vi.fn();
  const onClose = vi.fn();
  render(
    <ChatDatasetPicker
      alreadyInChat={[]}
      isAddDisabled={false}
      onAdd={onAdd}
      onClose={onClose}
      {...props}
    />,
  );
  return { onAdd, onClose };
};

const cardOf = async (title: string) => {
  let node: HTMLElement | null = await screen.findByText(title);
  while (node && !within(node).queryByRole("button", { name: /^select/i })) {
    node = node.parentElement;
  }
  if (!node) throw new Error(`No card for ${title}`);
  return within(node);
};
const pick = async (title: string) =>
  userEvent.click(
    (await cardOf(title)).getByRole("button", { name: "Select" }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  forgetGlobalPermissions();
  api.sessionPrincipalId = null;
  flags.enabled = [];
  api.queryDatasets.mockResolvedValue(
    page([usable("a", "Rainfall"), usable("b", "Census"), usable("c", "Soil")]),
  );
  api.getFieldsOfScience.mockResolvedValue([]);
  api.getLicenses.mockResolvedValue([{ code: "mit", name: "MIT" }]);
});

describe("ChatDatasetPicker – picking", () => {
  it("returns the picked datasets and closes", async () => {
    const { onAdd, onClose } = renderPicker();
    await pick("Rainfall");
    await pick("Soil");
    await userEvent.click(
      screen.getByRole("button", { name: "Add Selected (2)" }),
    );

    expect(onAdd).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ id: "a", title: "Rainfall" }),
      expect.objectContaining({ id: "c", title: "Soil" }),
    ]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("shows a dataset already in the chat as selected, without counting or returning it", async () => {
    const { onAdd } = renderPicker({ alreadyInChat: ["a"] });

    expect(
      (await cardOf("Rainfall")).getByRole("button", { name: "Selected" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Add Selected (0)" }),
    ).toBeDisabled();

    await pick("Census");
    await userEvent.click(
      screen.getByRole("button", { name: "Add Selected (1)" }),
    );

    expect(onAdd).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ id: "b" }),
    ]);
  });

  it("stops counting a pick that joins the chat while the dialog is open", async () => {
    const onAdd = vi.fn();
    const picker = (alreadyInChat: string[]) => (
      <ChatDatasetPicker
        alreadyInChat={alreadyInChat}
        isAddDisabled={false}
        onAdd={onAdd}
        onClose={vi.fn()}
      />
    );
    const { rerender } = render(picker([]));
    await pick("Rainfall");
    await pick("Census");

    rerender(picker(["a"]));
    await userEvent.click(
      screen.getByRole("button", { name: "Add Selected (1)" }),
    );

    expect(onAdd).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ id: "b" }),
    ]);
  });

  it("keeps the picks but can't add them while the chat is busy", async () => {
    renderPicker({ isAddDisabled: true });
    await pick("Rainfall");

    expect(
      screen.getByRole("button", { name: "Add Selected (1)" }),
    ).toBeDisabled();
  });

  it("speaks about the chat, not a collection", async () => {
    renderPicker();
    await cardOf("Rainfall");

    expect(
      screen.getByText("Select datasets to add to this chat"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/collection/i)).toBeNull();
  });

  it("keeps the note of the open conversation", async () => {
    sessionStorage.setItem("lastConversationId", "conv-1");
    renderPicker();
    await cardOf("Rainfall");

    expect(sessionStorage.getItem("lastConversationId")).toBe("conv-1");
  });
});

const NOTHING_FOUND = /^No datasets/;
const search = async (text: string) => {
  const box = screen.getByRole("textbox");
  await userEvent.clear(box);
  await userEvent.type(box, `${text}{Enter}`);
};
const offsets = () =>
  api.queryDatasets.mock.calls.map(([payload]) => payload.page.Offset);

describe("ChatDatasetPicker – datasets the user may chat with", () => {
  it("leaves out browse-only datasets and datasets without permission data", async () => {
    api.queryDatasets.mockResolvedValue(
      page([
        usable("a", "Rainfall"),
        browseOnly("b", "Census"),
        { id: "c", name: "Soil" },
      ]),
    );
    renderPicker();
    await cardOf("Rainfall");

    expect(screen.queryByText("Census")).toBeNull();
    expect(screen.queryByText("Soil")).toBeNull();
  });

  it("lists datasets without an own grant when the global permissions include search", async () => {
    api.sessionPrincipalId = "user-1";
    api.getPrincipalPermissions.mockResolvedValue(["SearchDataset"]);
    api.queryDatasets.mockResolvedValue(page([{ id: "c", name: "Soil" }]));
    renderPicker();

    expect(await screen.findByText("Soil")).toBeInTheDocument();
  });

  it("falls back to each dataset's own grant when the global permissions fail", async () => {
    api.sessionPrincipalId = "user-1";
    api.getPrincipalPermissions.mockRejectedValue(new Error("down"));
    api.queryDatasets.mockResolvedValue(
      page([usable("a", "Rainfall"), browseOnly("b", "Census")]),
    );
    renderPicker();
    await cardOf("Rainfall");

    expect(screen.queryByText("Census")).toBeNull();
  });

  it("is loading until the global permissions are known", async () => {
    let answer: (permissions: string[]) => void = () => {};
    api.sessionPrincipalId = "user-1";
    api.getPrincipalPermissions.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    api.queryDatasets.mockResolvedValue(page([browseOnly("b", "Census")]));
    renderPicker();
    await waitFor(() => expect(api.queryDatasets).toHaveBeenCalled());
    await act(async () => {});

    expect(screen.getByText("Loading datasets…")).toBeInTheDocument();
    expect(screen.queryByText(NOTHING_FOUND)).toBeNull();

    await act(async () => answer(["SearchDataset"]));

    expect(await screen.findByText("Census")).toBeInTheDocument();
  });

  it("goes on to the next page when the first holds nothing usable", async () => {
    let nextPage: (value: unknown) => void = () => {};
    api.queryDatasets
      .mockResolvedValueOnce(page([browseOnly("b", "Census")], 2))
      .mockReturnValueOnce(
        new Promise((resolve) => {
          nextPage = resolve;
        }),
      );
    renderPicker();
    await waitFor(() => expect(offsets()).toEqual([0, 1]));

    expect(screen.getByText("Loading datasets…")).toBeInTheDocument();
    expect(screen.queryByText(NOTHING_FOUND)).toBeNull();

    await act(async () => nextPage(page([usable("a", "Rainfall")], 2)));

    expect(await screen.findByText("Rainfall")).toBeInTheDocument();
    expect(offsets()).toEqual([0, 1]);
  });

  it("says nothing was found only after the last page", async () => {
    api.queryDatasets
      .mockResolvedValueOnce(page([browseOnly("b", "Census")], 2))
      .mockResolvedValueOnce(page([browseOnly("c", "Soil")], 2));
    renderPicker();

    expect(await screen.findByText(NOTHING_FOUND)).toBeInTheDocument();
    expect(offsets()).toEqual([0, 1]);
  });

  it("goes past unusable pages when more datasets are asked for", async () => {
    api.queryDatasets
      .mockResolvedValueOnce(page([usable("a", "Rainfall")], 3))
      .mockResolvedValueOnce(page([browseOnly("b", "Census")], 3))
      .mockResolvedValueOnce(page([usable("c", "Soil")], 3));
    renderPicker();
    await cardOf("Rainfall");
    expect(offsets()).toEqual([0]);

    await userEvent.click(
      screen.getByRole("button", { name: "Load more datasets" }),
    );

    expect(await screen.findByText("Soil")).toBeInTheDocument();
    expect(offsets()).toEqual([0, 1, 2]);
  });

  it("shows how many it lists, not the Gateway's total", async () => {
    api.queryDatasets.mockResolvedValue(
      page([usable("a", "Rainfall"), browseOnly("b", "Census")], 40),
    );
    renderPicker();
    await cardOf("Rainfall");

    expect(screen.getByText("1 result")).toBeInTheDocument();
  });

  it("shows a failed next page as a failure and repeats that page", async () => {
    api.queryDatasets
      .mockResolvedValueOnce(page([browseOnly("b", "Census")], 2))
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(page([usable("a", "Rainfall")], 2));
    renderPicker();

    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByText(NOTHING_FOUND)).toBeNull();
    expect(offsets()).toEqual([0, 1]);

    await userEvent.click(retry);

    expect(await screen.findByText("Rainfall")).toBeInTheDocument();
    expect(offsets()).toEqual([0, 1, 1]);
  });
});

describe("ChatDatasetPicker – what it leaves out", () => {
  it("offers no collection actions", async () => {
    renderPicker();
    await cardOf("Rainfall");

    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Add to favorites" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Selected dataset actions" }),
    ).toBeNull();
  });
});

describe("ChatDatasetPicker – Smart search", () => {
  const smartSwitch = () =>
    screen.getByRole("button", { name: "Smart search switch" });
  const discovered = (dataset: unknown) => ({
    dataset,
    maxSimilarity: 0.8,
    hits: [{ content: "Monthly rain totals", similarity: 0.8 }],
  });

  it("starts with the name search", async () => {
    renderPicker();
    await cardOf("Rainfall");

    expect(smartSwitch()).toHaveAttribute("aria-pressed", "false");
    expect(api.searchCrossDataset).not.toHaveBeenCalled();
  });

  it("lists only the found datasets the user may chat with", async () => {
    api.searchCrossDataset.mockResolvedValue({
      result: [
        discovered(browseOnly("x", "Locked")),
        discovered({ id: "y", name: "Unknown access" }),
        discovered(usable("z", "Precipitation")),
      ],
    });
    renderPicker();
    await cardOf("Rainfall");
    await userEvent.click(smartSwitch());
    await search("where does it rain");

    expect(await screen.findByText("Precipitation")).toBeInTheDocument();
    expect(screen.queryByText("Locked")).toBeNull();
    expect(screen.queryByText("Unknown access")).toBeNull();
    expect(api.searchCrossDataset).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ query: "where does it rain" }),
    );
  });

  it("keeps the picks when Smart search is turned on and off", async () => {
    api.searchCrossDataset.mockResolvedValue({
      result: [discovered(usable("z", "Precipitation"))],
    });
    const { onAdd } = renderPicker();
    await pick("Rainfall");
    await userEvent.click(smartSwitch());
    await search("where does it rain");
    await pick("Precipitation");
    await userEvent.click(smartSwitch());
    await cardOf("Census");
    await userEvent.click(
      screen.getByRole("button", { name: "Add Selected (2)" }),
    );

    expect(onAdd).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ id: "a" }),
      expect.objectContaining({ id: "z" }),
    ]);
  });

  it("repeats a failed Smart search on retry", async () => {
    api.searchCrossDataset
      .mockRejectedValueOnce(
        gatewayErrorFromResponse(424, upstreamFailureBody(503)),
      )
      .mockResolvedValueOnce({
        result: [discovered(usable("z", "Precipitation"))],
      });
    renderPicker();
    await cardOf("Rainfall");
    await userEvent.click(smartSwitch());
    await search("where does it rain");

    expect(
      await screen.findByText(/Smart search is not available right now/),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Precipitation")).toBeInTheDocument();
    expect(api.searchCrossDataset).toHaveBeenCalledTimes(2);
  });

  it("does not blame filters, which Smart search ignores, for an empty result", async () => {
    api.searchCrossDataset.mockResolvedValue({ result: [] });
    renderPicker();
    await cardOf("Rainfall");
    await userEvent.click(screen.getByRole("button", { name: "Filter" }));
    await userEvent.click(await screen.findByText("MIT"));
    await userEvent.click(
      screen.getByRole("button", { name: "Apply Filters" }),
    );
    await cardOf("Rainfall");
    await userEvent.click(smartSwitch());
    await search("volcano");

    expect(
      await screen.findByText("No datasets you can chat with match “volcano”."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });
});

describe("ChatDatasetPicker – example packages", () => {
  it("lists no example packages, also when they are turned on", async () => {
    flags.enabled = ["datasetPackage"];
    renderPicker();
    await cardOf("Rainfall");
    await search("climate");
    await cardOf("Rainfall");

    expect(screen.queryByText("Climate Analysis Bundle")).toBeNull();
  });
});

describe("ChatDatasetPicker – states", () => {
  it("offers to clear a search that finds nothing", async () => {
    renderPicker();
    await cardOf("Rainfall");
    api.queryDatasets.mockResolvedValueOnce(page([]));
    await search("volcano");

    const message = await screen.findByText(
      "No datasets you can chat with match “volcano”.",
    );
    const state = within(message.parentElement as HTMLElement);
    await userEvent.click(state.getByRole("button", { name: "Clear search" }));

    expect(await screen.findByText("Rainfall")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("offers nothing to clear when no search was made", async () => {
    api.queryDatasets.mockResolvedValue(page([]));
    renderPicker();
    await screen.findByText(NOTHING_FOUND);

    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
  });

  it("names the filters when they leave nothing, and clears them", async () => {
    renderPicker();
    await cardOf("Rainfall");
    api.queryDatasets.mockResolvedValue(page([]));
    await userEvent.click(screen.getByRole("button", { name: "Filter" }));
    await userEvent.click(await screen.findByText("MIT"));
    await userEvent.click(
      screen.getByRole("button", { name: "Apply Filters" }),
    );
    await screen.findByText("No datasets you can chat with match the filters.");
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();

    api.queryDatasets.mockResolvedValue(page([usable("a", "Rainfall")]));
    await userEvent.click(
      screen.getByRole("button", { name: "Clear filters" }),
    );

    expect(await screen.findByText("Rainfall")).toBeInTheDocument();
  });

  it("keeps the picks across searches", async () => {
    const { onAdd } = renderPicker();
    await pick("Rainfall");
    api.queryDatasets.mockResolvedValueOnce(page([usable("z", "Volcanoes")]));
    await search("volcano");
    await pick("Volcanoes");
    await userEvent.click(
      screen.getByRole("button", { name: "Add Selected (2)" }),
    );

    expect(onAdd).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ id: "a" }),
      expect.objectContaining({ id: "z" }),
    ]);
  });

  it("shows a failed list in the common format and keeps the picks on retry", async () => {
    const { onAdd } = renderPicker();
    await pick("Rainfall");
    api.queryDatasets.mockRejectedValueOnce(
      gatewayErrorFromResponse(424, upstreamFailureBody(503)),
    );
    await search("volcano");

    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByText(NOTHING_FOUND)).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Show error details" }),
    );
    expect(screen.getByText(CORRELATION_ID)).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    await userEvent.click(retry);
    await cardOf("Census");
    await userEvent.click(
      screen.getByRole("button", { name: "Add Selected (1)" }),
    );

    expect(onAdd).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ id: "a" }),
    ]);
  });
});

function OpenerAndPicker({ onAdd = vi.fn() }: { onAdd?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Add datasets
      </button>
      {open && (
        <ChatDatasetPicker
          alreadyInChat={[]}
          isAddDisabled={false}
          onAdd={onAdd}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

describe("ChatDatasetPicker – keyboard", () => {
  const openWithKeyboard = async () => {
    render(<OpenerAndPicker />);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await cardOf("Rainfall");
    return screen.getByRole("dialog", { name: "Add datasets" });
  };
  const opener = () => screen.getByRole("button", { name: "Add datasets" });

  it("keeps focus inside the dialog", async () => {
    const dialog = await openWithKeyboard();

    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await userEvent.tab({ shift: true });
    await userEvent.tab({ shift: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it.each([
    ["Escape", () => userEvent.keyboard("{Escape}")],
    [
      "Close",
      () => userEvent.click(screen.getByRole("button", { name: "Close" })),
    ],
    [
      "Cancel",
      () => userEvent.click(screen.getByRole("button", { name: "Cancel" })),
    ],
  ])("closes on %s, returns focus and forgets the picks", async (_, close) => {
    await openWithKeyboard();
    await pick("Rainfall");

    await close();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener()).toHaveFocus();

    await userEvent.click(opener());
    await cardOf("Rainfall");
    expect(
      screen.getByRole("button", { name: "Add Selected (0)" }),
    ).toBeDisabled();
  });

  it("closes only the filter on Escape in the filter dialog", async () => {
    const dialog = await openWithKeyboard();
    const filterButton = screen.getByRole("button", { name: "Filter" });
    await userEvent.click(filterButton);
    const filters = screen.getByRole("dialog", { name: "Filters" });
    expect(filters).toContainElement(document.activeElement as HTMLElement);

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull();
    expect(dialog).toBeInTheDocument();
    expect(filterButton).toHaveFocus();
  });

  it("closes only the sort menu on Escape and keeps the picks", async () => {
    await openWithKeyboard();
    await pick("Rainfall");
    const sortButton = screen.getByRole("button", { name: "Name (A-Z)" });
    await userEvent.click(sortButton);
    expect(screen.getByText("Sort by")).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByText("Sort by")).toBeNull();
    expect(sortButton).toHaveFocus();
    expect(
      screen.getByRole("button", { name: "Add Selected (1)" }),
    ).toBeEnabled();
  });

  it("closes the sort menu when focus leaves it, so Escape closes the filter", async () => {
    await openWithKeyboard();
    await userEvent.click(screen.getByRole("button", { name: "Name (A-Z)" }));
    act(() => screen.getByRole("button", { name: "Filter" }).focus());
    expect(screen.queryByText("Sort by")).toBeNull();

    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "Filters" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull();
  });

  it("keeps focus in the dialog when the last page removes Load more", async () => {
    api.queryDatasets
      .mockResolvedValueOnce(page([usable("a", "Rainfall")], 2))
      .mockResolvedValueOnce(page([usable("b", "Census")], 2));
    const dialog = await openWithKeyboard();
    await userEvent.click(
      screen.getByRole("button", { name: "Load more datasets" }),
    );
    await cardOf("Census");

    expect(
      screen.queryByRole("button", { name: "Load more datasets" }),
    ).toBeNull();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it("keeps focus in the dialog when the pressed control goes away", async () => {
    api.queryDatasets.mockRejectedValueOnce(new Error("down"));
    render(<OpenerAndPicker />);
    await userEvent.click(opener());
    await userEvent.click(
      await screen.findByRole("button", { name: "Try again" }),
    );
    await cardOf("Rainfall");

    expect(screen.getByRole("dialog")).toContainElement(
      document.activeElement as HTMLElement,
    );
  });
});
