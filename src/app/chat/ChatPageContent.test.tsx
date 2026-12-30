import { act, render, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayError, GatewayErrorKind } from "@/lib/gatewayError";

let params: Record<string, string> = {};
let searchParams = new URLSearchParams();
const chatProps = vi.fn();
const router = { push: vi.fn(), replace: vi.fn() };
const api = {
  hasToken: false,
  sessionPrincipalId: null as string | null,
  getPrincipalPermissions: vi.fn(),
  queryDatasets: vi.fn().mockResolvedValue({ items: [] }),
  getConversation: vi.fn().mockResolvedValue({}),
  queryMessages: vi.fn().mockResolvedValue({ items: [] }),
  getConversationDatasetLinks: vi
    .fn()
    .mockResolvedValue({ eTag: "tag-1", links: [] }),
  patchConversationDatasets: vi.fn().mockResolvedValue(undefined),
};

vi.mock("next/navigation", () => ({
  useParams: () => params,
  useSearchParams: () => searchParams,
  usePathname: () => "/chat",
  useRouter: () => router,
}));
vi.mock("@/hooks/useApi", () => ({ useApi: () => api }));
vi.mock("@/components/Chat", () => ({
  default: (props: Record<string, unknown>) => {
    chatProps(props);
    return null;
  },
}));
vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/ProtectedPage", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ProtectedPage: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

import { forgetGlobalPermissions } from "@/lib/chatSelection/globalPermissions";
import { chatUrlForDatasets } from "@/lib/chatSelection/handover";
import { REOPEN_FAILED_NOTICE } from "@/lib/chatSelection/resolve";
import { firstTurns } from "@/lib/firstTurns";
import { handoffStore } from "@/lib/intentRouting/handoffStore";
import { DATASETS_UNAVAILABLE } from "@/lib/messageUtils";
import { ChatPageContent } from "./ChatPageContent";

const handOff = (intent: "question" | "dataset_search" = "question") => {
  const id = handoffStore.create({
    originalQuery: "What is the mean temperature in Athens?",
    retrievalQuery: "Athens temperature",
    intent,
    chosenBy: "classifier",
  });
  searchParams = new URLSearchParams({ handoff: id });
  return id;
};

const lastChatProps = () => chatProps.mock.calls.at(-1)?.[0] ?? {};

describe("ChatPageContent – Home handoff", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params = {};
    searchParams = new URLSearchParams();
  });

  it("passes a pending question handoff to a new chat with no selected datasets", () => {
    const id = handOff();
    render(<ChatPageContent />);
    expect(lastChatProps().initialHandoff).toEqual({
      id,
      originalQuery: "What is the mean temperature in Athens?",
    });
    expect(lastChatProps().selectedDatasets).toEqual([]);
  });

  it("has no handoff on direct entry", () => {
    render(<ChatPageContent />);
    expect(lastChatProps().initialHandoff).toBeUndefined();
  });

  it("ignores a dataset-search handoff", () => {
    handOff("dataset_search");
    render(<ChatPageContent />);
    expect(lastChatProps().initialHandoff).toBeUndefined();
  });

  it("ignores a handoff on an existing conversation", () => {
    handOff();
    params = { conversationId: "conv-1" };
    render(<ChatPageContent />);
    expect(lastChatProps().initialHandoff).toBeUndefined();
  });

  it("ignores an unknown handoff id", () => {
    searchParams = new URLSearchParams({ handoff: "unknown" });
    render(<ChatPageContent />);
    expect(lastChatProps().initialHandoff).toBeUndefined();
  });
});

describe("ChatPageContent – dataset details", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params = {};
    searchParams = new URLSearchParams();
    api.hasToken = true;
  });

  it("does not load a catalogue page for a new chat", async () => {
    render(<ChatPageContent />);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(api.queryDatasets).not.toHaveBeenCalled();
  });
});

const SEARCHABLE_A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";
const SEARCHABLE_B = "b7c1e4a2-9d38-4f60-8c25-1a7e3b9d05f4";
const BROWSE_ONLY = "c1b9e4a7-5d23-4f80-8e6a-9f0d3b7c1e52";
const NO_PERMISSIONS = "5f0c1d2e-0000-4000-8000-000000000001";
const UNKNOWN = "5f0c1d2e-0000-4000-8000-000000000099";

describe("ChatPageContent – dataset hand-over", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    params = {};
    searchParams = new URLSearchParams();
    api.hasToken = true;
    api.queryDatasets.mockResolvedValue({
      items: [
        {
          id: SEARCHABLE_A,
          name: "Air quality",
          permissions: ["searchdataset"],
        },
        { id: SEARCHABLE_B, name: "Rainfall", permissions: ["searchdataset"] },
      ],
    });
  });

  it("selects the handed-over datasets in order and submits nothing", async () => {
    searchParams = new URLSearchParams({
      datasets: `${SEARCHABLE_B},${SEARCHABLE_A}`,
    });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([
        SEARCHABLE_B,
        SEARCHABLE_A,
      ]),
    );
    expect(lastChatProps().initialHandoff).toBeUndefined();
  });

  describe("a long list kept in this tab", () => {
    const longList = () => [
      SEARCHABLE_A,
      SEARCHABLE_B,
      ...Array.from(
        { length: 49 },
        (_, i) =>
          `00000000-0000-4000-8000-${(i + 1).toString(16).padStart(12, "0")}`,
      ),
    ];
    const handOverAs = (principalId: string) => {
      const url = chatUrlForDatasets(longList(), principalId);
      searchParams = new URLSearchParams(url.slice(url.indexOf("?") + 1));
    };
    afterEach(() => {
      api.sessionPrincipalId = null;
      window.sessionStorage.clear();
    });

    it("is selected for the user who chose it", async () => {
      handOverAs("user-1");
      api.sessionPrincipalId = "user-1";
      render(<ChatPageContent />);

      await waitFor(() =>
        expect(lastChatProps().selectedDatasets).toEqual([
          SEARCHABLE_A,
          SEARCHABLE_B,
        ]),
      );
    });

    it("is not looked up for another user signed in on the tab", async () => {
      handOverAs("user-1");
      api.sessionPrincipalId = "user-2";
      render(<ChatPageContent />);

      await act(async () => {});
      expect(api.queryDatasets).not.toHaveBeenCalled();
      expect(lastChatProps().selectedDatasets).toEqual([]);
    });

    it("keeps edits made in Chat while the session is briefly renewed", async () => {
      handOverAs("user-1");
      api.sessionPrincipalId = "user-1";
      const { rerender } = render(<ChatPageContent />);
      await waitFor(() =>
        expect(lastChatProps().selectedDatasets).toEqual([
          SEARCHABLE_A,
          SEARCHABLE_B,
        ]),
      );
      const onChange = lastChatProps().onSelectedDatasetsChange as (
        ids: string[],
      ) => void;
      act(() => onChange([SEARCHABLE_A]));

      api.hasToken = false;
      api.sessionPrincipalId = null;
      rerender(<ChatPageContent />);
      api.hasToken = true;
      api.sessionPrincipalId = "user-1";
      rerender(<ChatPageContent />);
      await act(async () => {});

      expect(api.queryDatasets).toHaveBeenCalledTimes(1);
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]);
    });

    it("drops the list when another account signs in after a renewal", async () => {
      handOverAs("user-1");
      api.sessionPrincipalId = "user-1";
      const { rerender } = render(<ChatPageContent />);
      await waitFor(() =>
        expect(lastChatProps().selectedDatasets).toHaveLength(2),
      );

      api.sessionPrincipalId = null;
      rerender(<ChatPageContent />);
      api.sessionPrincipalId = "user-2";
      rerender(<ChatPageContent />);
      await act(async () => {});

      expect(lastChatProps().selectedDatasets).toEqual([]);
    });
  });

  it("resolves the hand-over with one lookup of only the fields it uses", async () => {
    searchParams = new URLSearchParams({
      datasets: `${SEARCHABLE_B},${SEARCHABLE_A}`,
    });
    render(<ChatPageContent />);

    await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));
    const payload = api.queryDatasets.mock.calls[0][0];
    expect(payload.ids).toEqual([SEARCHABLE_B, SEARCHABLE_A]);
    expect(payload.project.fields).toEqual([
      "id",
      "name",
      "permissions.searchDataset",
    ]);
  });

  it("orders the lookup, since the Gateway refuses paging without ordering", async () => {
    searchParams = new URLSearchParams({
      datasets: `${SEARCHABLE_B},${SEARCHABLE_A}`,
    });
    render(<ChatPageContent />);

    await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));
    const payload = api.queryDatasets.mock.calls[0][0];
    expect(payload.page).toEqual({ Offset: 0, Size: 2 });
    expect(payload.Order).toEqual({ Items: ["+code"] });
  });

  it("shows no selection until the lookup has answered", () => {
    api.queryDatasets.mockReturnValue(new Promise(() => {}));
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    render(<ChatPageContent />);

    expect(lastChatProps().selectedDatasets).toEqual([]);
  });

  it("tells Chat the selection is still loading until the lookup answers", async () => {
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    render(<ChatPageContent />);
    expect(lastChatProps().isSelectionLoading).toBe(true);

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );
    expect(lastChatProps().isSelectionLoading).toBe(false);
  });

  it("is loading again when going back to an earlier hand-over before the next one answered", async () => {
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() => expect(lastChatProps().isSelectionLoading).toBe(false));

    api.queryDatasets.mockReturnValue(new Promise(() => {}));
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_B });
    rerender(<ChatPageContent />);
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    rerender(<ChatPageContent />);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(lastChatProps().selectedDatasets).toEqual([]);
    expect(lastChatProps().isSelectionLoading).toBe(true);
  });

  it("stops loading when the lookup fails", async () => {
    api.queryDatasets.mockRejectedValue(new Error("502"));
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    render(<ChatPageContent />);

    await waitFor(() => expect(lastChatProps().selectionNotice).toBeDefined());
    expect(lastChatProps().isSelectionLoading).toBe(false);
  });

  it("keeps only datasets returned with the search permission, in order, and names them", async () => {
    api.queryDatasets.mockResolvedValue({
      items: [
        { id: BROWSE_ONLY, name: "Census", permissions: ["browsedataset"] },
        { id: SEARCHABLE_B, name: "Rainfall", permissions: ["searchdataset"] },
        { id: NO_PERMISSIONS, name: "Soil" },
        {
          id: SEARCHABLE_A,
          name: "Air quality",
          permissions: ["searchdataset"],
        },
      ],
    });
    searchParams = new URLSearchParams({
      datasets: [
        SEARCHABLE_A,
        BROWSE_ONLY,
        UNKNOWN,
        NO_PERMISSIONS,
        SEARCHABLE_B,
      ].join(","),
    });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([
        SEARCHABLE_A,
        SEARCHABLE_B,
      ]),
    );
    expect(lastChatProps().selectedDatasetNames).toEqual({
      [SEARCHABLE_A]: "Air quality",
      [SEARCHABLE_B]: "Rainfall",
    });
  });

  it("says how many datasets were removed", async () => {
    searchParams = new URLSearchParams({
      datasets: [SEARCHABLE_A, BROWSE_ONLY, UNKNOWN].join(","),
    });
    api.queryDatasets.mockResolvedValue({
      items: [
        {
          id: SEARCHABLE_A,
          name: "Air quality",
          permissions: ["searchdataset"],
        },
        { id: BROWSE_ONLY, name: "Census", permissions: ["browsedataset"] },
      ],
    });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectionNotice).toBe(
        "2 datasets were removed because you cannot search them or they no longer exist.",
      ),
    );
    expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]);
  });

  it("uses the singular for one removed dataset", async () => {
    searchParams = new URLSearchParams({
      datasets: [SEARCHABLE_A, UNKNOWN].join(","),
    });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectionNotice).toBe(
        "1 dataset was removed because you cannot search it or it no longer exists.",
      ),
    );
  });

  it("shows no notice when every dataset is kept", async () => {
    searchParams = new URLSearchParams({
      datasets: `${SEARCHABLE_A},${SEARCHABLE_B}`,
    });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toHaveLength(2),
    );
    expect(lastChatProps().selectionNotice).toBeUndefined();
  });

  it("selects nothing and says so when the lookup fails", async () => {
    api.queryDatasets.mockRejectedValue(new Error("502"));
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectionNotice).toBe(
        "We couldn't load the datasets you selected. Reload the page to try again, or select them again from Datasets.",
      ),
    );
    expect(lastChatProps().selectedDatasets).toEqual([]);
  });

  it("keeps the support reference off the notice when the Gateway gives one", async () => {
    api.queryDatasets.mockRejectedValue(
      new GatewayError("Something went wrong. Please try again.", {
        kind: GatewayErrorKind.Generic,
        status: 500,
        code: null,
        source: null,
        upstreamStatus: null,
        correlationId: "1f8ceb2a-5599-4583-ae69-4bd497afbe0c",
      }),
    );
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectionNotice).toBe(
        "We couldn't load the datasets you selected. Reload the page to try again, or select them again from Datasets.",
      ),
    );
    expect(lastChatProps().selectedDatasets).toEqual([]);
  });

  it("starts a sidebar new chat with nothing selected", async () => {
    searchParams = new URLSearchParams({
      datasets: [SEARCHABLE_A, UNKNOWN].join(","),
    });
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );

    searchParams = new URLSearchParams();
    rerender(<ChatPageContent />);

    await waitFor(() => expect(lastChatProps().selectedDatasets).toEqual([]));
    expect(lastChatProps().selectionNotice).toBeUndefined();
    expect(lastChatProps().selectedDatasetNames).toEqual({});
  });

  it("follows a new hand-over on the mounted page", async () => {
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );

    searchParams = new URLSearchParams({ datasets: SEARCHABLE_B });
    rerender(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_B]),
    );
    expect(api.queryDatasets).toHaveBeenCalledTimes(2);
  });

  it("drops the previous hand-over while the next one is looked up", async () => {
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );

    api.queryDatasets.mockReturnValueOnce(new Promise(() => {}));
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_B });
    rerender(<ChatPageContent />);

    await waitFor(() => expect(lastChatProps().selectedDatasets).toEqual([]));
    expect(lastChatProps().selectedDatasetNames).toEqual({});
  });

  it("does not look the same hand-over up again when the session token returns", async () => {
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );
    const onChange = lastChatProps().onSelectedDatasetsChange as (
      ids: string[],
    ) => void;
    act(() => onChange([]));

    api.hasToken = false;
    rerender(<ChatPageContent />);
    api.hasToken = true;
    rerender(<ChatPageContent />);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(api.queryDatasets).toHaveBeenCalledTimes(1);
    expect(lastChatProps().selectedDatasets).toEqual([]);
  });

  const editInChat = (ids: string[]) =>
    act(() => {
      lastChatProps().onSelectedDatasetsChange(ids);
      lastChatProps().followSelection(ids);
    });
  const lastAddress = () => {
    const url: string = router.replace.mock.calls.at(-1)?.[0] ?? "";
    return new URLSearchParams(url.slice(url.indexOf("?") + 1));
  };

  it("writes a change made in Chat to the address", async () => {
    searchParams = new URLSearchParams({
      tab: "x",
      datasets: `${SEARCHABLE_A},${SEARCHABLE_B}`,
    });
    render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toHaveLength(2),
    );

    editInChat([SEARCHABLE_B]);

    expect(router.replace).toHaveBeenCalledWith(
      `/chat?tab=x&datasets=${SEARCHABLE_B}`,
    );
  });

  it("writes nothing when the address carries no hand-over", async () => {
    render(<ChatPageContent />);

    editInChat([SEARCHABLE_A]);

    expect(router.replace).not.toHaveBeenCalled();
  });

  it("writes nothing for a reopened conversation", async () => {
    params = { conversationId: "conv-1" };
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    render(<ChatPageContent />);

    editInChat([SEARCHABLE_B]);

    expect(router.replace).not.toHaveBeenCalled();
  });

  it("writes nothing once the page is gone", async () => {
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    const { unmount } = render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );
    const follow = lastChatProps().followSelection as (ids: string[]) => void;

    unmount();
    follow([SEARCHABLE_B]);

    expect(router.replace).not.toHaveBeenCalled();
  });

  it("drops the failure notice once the same datasets are picked in Chat", async () => {
    api.queryDatasets.mockRejectedValueOnce(new Error("502"));
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectionNotice).toMatch(/^We couldn't load/),
    );

    editInChat([SEARCHABLE_A]);

    expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]);
    expect(lastChatProps().selectionNotice).toBeUndefined();
  });

  it("keeps the last of two quick changes while the address catches up", async () => {
    searchParams = new URLSearchParams({
      datasets: `${SEARCHABLE_A},${SEARCHABLE_B}`,
    });
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toHaveLength(2),
    );

    editInChat([SEARCHABLE_B]);
    const first = lastAddress();
    editInChat([SEARCHABLE_A]);
    const second = lastAddress();
    searchParams = first;
    rerender(<ChatPageContent />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    searchParams = second;
    rerender(<ChatPageContent />);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]);
    expect(api.queryDatasets).toHaveBeenCalledTimes(1);
  });

  it("keeps a selection longer than the address can carry", async () => {
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );
    const many = Array.from(
      { length: 505 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );

    editInChat(many);
    searchParams = lastAddress();
    rerender(<ChatPageContent />);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(lastChatProps().selectedDatasets).toEqual(many);
    expect(api.queryDatasets).toHaveBeenCalledTimes(1);
  });

  it("keeps a selection Chat wrote to the address, without a new lookup", async () => {
    searchParams = new URLSearchParams({
      datasets: `${SEARCHABLE_A},${SEARCHABLE_B}`,
    });
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([
        SEARCHABLE_A,
        SEARCHABLE_B,
      ]),
    );

    editInChat([SEARCHABLE_B]);
    searchParams = lastAddress();
    rerender(<ChatPageContent />);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_B]);
    expect(lastChatProps().isSelectionLoading).toBe(false);
    expect(lastChatProps().selectedDatasetNames).toEqual({
      [SEARCHABLE_A]: "Air quality",
      [SEARCHABLE_B]: "Rainfall",
    });
    expect(api.queryDatasets).toHaveBeenCalledTimes(1);
  });

  it("keeps a selection made in Chat while the address does not change", async () => {
    const { rerender } = render(<ChatPageContent />);
    const onChange = lastChatProps().onSelectedDatasetsChange as (
      ids: string[],
    ) => void;
    act(() => onChange([SEARCHABLE_A]));

    searchParams = new URLSearchParams();
    rerender(<ChatPageContent />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]);
  });

  it("keeps the pinned dataset of Weather or Math chat and sends no lookup", async () => {
    const pinned = "9c8b7a65-4321-4def-90ab-cdef01234567";
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    render(<ChatPageContent forcedDatasetIds={[pinned]} />);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(api.queryDatasets).not.toHaveBeenCalled();
    expect(lastChatProps().selectedDatasets).toEqual([pinned]);
  });

  it("selects a reopened conversation's own datasets, whatever the address carries", async () => {
    api.getConversation.mockResolvedValue({
      datasets: [{ dataset: { id: SEARCHABLE_B, code: "rain" } }],
    });
    params = { conversationId: "conv-1" };
    searchParams = new URLSearchParams({ datasets: SEARCHABLE_A });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_B]),
    );
    expect(api.queryDatasets.mock.calls[0][0].ids).toEqual([SEARCHABLE_B]);
  });

  it("selects the saved datasets, not every dataset the proposals offered", async () => {
    api.getConversation.mockResolvedValue({
      datasets: [{ dataset: { id: SEARCHABLE_B } }],
      messages: [
        {
          kind: 1,
          data: {
            payload: [
              { dataset: { id: SEARCHABLE_A } },
              { dataset: { id: BROWSE_ONLY } },
              { dataset: { id: NO_PERMISSIONS } },
            ],
          },
        },
      ],
    });
    api.queryDatasets.mockResolvedValue({
      items: [
        { id: SEARCHABLE_B, permissions: ["searchdataset"] },
        { id: SEARCHABLE_A, permissions: ["searchdataset"] },
        { id: BROWSE_ONLY, permissions: ["browsedataset"] },
        { id: NO_PERMISSIONS },
      ],
    });
    params = { conversationId: "conv-2" };
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_B]),
    );
    expect(api.queryDatasets.mock.calls[0][0].ids).toEqual([
      SEARCHABLE_B,
      SEARCHABLE_A,
      BROWSE_ONLY,
      NO_PERMISSIONS,
    ]);
  });

  it("says how many stored discovery results were not reselected, until the selection changes", async () => {
    api.getConversation.mockResolvedValue({
      datasets: [],
      messages: [
        {
          kind: 1,
          data: {
            payload: [
              { dataset: { id: SEARCHABLE_A } },
              { dataset: { id: BROWSE_ONLY } },
              { dataset: { id: UNKNOWN } },
            ],
          },
        },
      ],
    });
    api.queryDatasets.mockResolvedValue({
      items: [
        { id: SEARCHABLE_A, permissions: ["searchdataset"] },
        { id: BROWSE_ONLY, permissions: ["browsedataset"] },
      ],
    });
    params = { conversationId: "conv-4" };
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectionNotice).toBe(
        "2 datasets from this conversation weren't selected because you can't search them or they're no longer available.",
      ),
    );
    expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]);

    await act(async () => lastChatProps().onSelectedDatasetsChange([]));
    expect(lastChatProps().selectionNotice).toBeUndefined();
  });

  it("passes a reopened conversation's history only once checked, with only the stored results the user may search", async () => {
    const storedResults = {
      id: "m1",
      kind: 1,
      data: {
        kind: 1,
        payload: [
          { dataset: { id: SEARCHABLE_A, name: "Air" } },
          { dataset: { id: BROWSE_ONLY, name: "Census" } },
        ],
      },
    };
    api.getConversation.mockResolvedValue({
      datasets: [],
      messages: [storedResults],
    });
    api.queryMessages.mockResolvedValue({ items: [storedResults] });
    api.queryDatasets.mockResolvedValue({
      items: [
        { id: SEARCHABLE_A, permissions: ["searchdataset"] },
        { id: BROWSE_ONLY, permissions: ["browsedataset"] },
      ],
    });
    params = { conversationId: "conv-5" };
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().initialMessages?.[0]?.data.payload).toEqual([
        { dataset: { id: SEARCHABLE_A, name: "Air" } },
      ]),
    );
    const passed = chatProps.mock.calls
      .map(([props]) => props.initialMessages)
      .filter((messages) => Array.isArray(messages) && messages.length > 0);
    for (const messages of passed) {
      expect(messages[0].data.payload).toHaveLength(1);
    }
  });

  it("still passes a reopened conversation's history, without stored proposals, when the conversation can't be read", async () => {
    api.getConversation.mockRejectedValue(new Error("502"));
    api.queryMessages.mockResolvedValue({
      items: [
        {
          id: "m1",
          kind: 1,
          data: { kind: 1, payload: [{ dataset: { id: SEARCHABLE_A } }] },
        },
      ],
    });
    params = { conversationId: "conv-6" };
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().initialMessages?.[0]?.data.payload).toBe(
        DATASETS_UNAVAILABLE,
      ),
    );
  });

  it("passes ?collection= on as before and sends no lookup", async () => {
    searchParams = new URLSearchParams({ collection: "col-7" });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().initialCollectionId).toBe("col-7"),
    );
    expect(api.queryDatasets).not.toHaveBeenCalled();
  });

  it("passes a Home question hand-off on as before and sends no lookup", async () => {
    const id = handOff();
    render(<ChatPageContent />);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(lastChatProps().initialHandoff).toMatchObject({ id });
    expect(api.queryDatasets).not.toHaveBeenCalled();
  });

  it.each([
    ["no hand-over", ""],
    ["an empty list", "datasets="],
    ["only malformed IDs", "datasets=abc,<script>"],
  ])("sends no lookup for %s", async (_label, query) => {
    searchParams = new URLSearchParams(query);
    render(<ChatPageContent />);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(api.queryDatasets).not.toHaveBeenCalled();
    expect(lastChatProps().selectedDatasets).toEqual([]);
    expect(lastChatProps().selectionNotice).toBeUndefined();
    expect(lastChatProps().isSelectionLoading).toBe(false);
  });
});

describe("ChatPageContent – global search permission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    forgetGlobalPermissions();
    params = {};
    searchParams = new URLSearchParams();
    api.hasToken = true;
    api.sessionPrincipalId = "user-1";
    api.getPrincipalPermissions.mockResolvedValue(["SearchDataset"]);
    api.queryDatasets.mockResolvedValue({
      items: [{ id: NO_PERMISSIONS, name: "Soil" }],
    });
  });

  afterEach(() => {
    api.sessionPrincipalId = null;
  });

  it("keeps a handed-over dataset without own grant", async () => {
    searchParams = new URLSearchParams({
      datasets: `${NO_PERMISSIONS},${UNKNOWN}`,
    });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([NO_PERMISSIONS]),
    );
    expect(lastChatProps().selectedDatasetNames).toEqual({
      [NO_PERMISSIONS]: "Soil",
    });
  });

  it("keeps the hand-over loading until the global permissions answer", async () => {
    let answer: (permissions: string[]) => void = () => {};
    api.getPrincipalPermissions.mockReturnValue(
      new Promise<string[]>((resolve) => {
        answer = resolve;
      }),
    );
    searchParams = new URLSearchParams({ datasets: NO_PERMISSIONS });
    render(<ChatPageContent />);

    await waitFor(() => expect(api.queryDatasets).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lastChatProps().selectedDatasets).toEqual([]);
    expect(lastChatProps().isSelectionLoading).toBe(true);
    expect(lastChatProps().selectionNotice).toBeUndefined();

    await act(async () => answer(["SearchDataset"]));
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([NO_PERMISSIONS]),
    );
    expect(lastChatProps().isSelectionLoading).toBe(false);
  });

  it("falls back to the dataset's own grant when the global permissions fail", async () => {
    api.getPrincipalPermissions.mockRejectedValue(new Error("down"));
    searchParams = new URLSearchParams({ datasets: NO_PERMISSIONS });
    render(<ChatPageContent />);

    await waitFor(() => expect(lastChatProps().isSelectionLoading).toBe(false));
    expect(lastChatProps().selectedDatasets).toEqual([]);
    expect(lastChatProps().selectionNotice).toMatch(/1 dataset was removed/);
  });

  it("reselects stored discovery results without own grant in a reopened conversation", async () => {
    api.getConversation.mockResolvedValue({
      datasets: [],
      messages: [
        { kind: 1, data: { payload: [{ dataset: { id: NO_PERMISSIONS } }] } },
      ],
    });
    params = { conversationId: "conv-3" };
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([NO_PERMISSIONS]),
    );
  });
});

describe("ChatPageContent – a conversation keeps its own selection (D18)", () => {
  const CONV = "c0ffee00-0000-4000-8000-0000000000d1";
  const stored = () => sessionStorage.getItem(`chatSelection:${CONV}`);
  const storeTab = (ids: string[], principalId = "user-1") =>
    sessionStorage.setItem(
      `chatSelection:${CONV}`,
      JSON.stringify({ version: 1, principalId, ids }),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    forgetGlobalPermissions();
    params = { conversationId: CONV };
    searchParams = new URLSearchParams();
    api.hasToken = true;
    api.sessionPrincipalId = "user-1";
    api.getPrincipalPermissions.mockResolvedValue([]);
    api.getConversation.mockResolvedValue({
      datasets: [{ dataset: { id: SEARCHABLE_A } }],
      messages: [
        {
          kind: 1,
          data: {
            payload: [
              { dataset: { id: SEARCHABLE_A } },
              { dataset: { id: SEARCHABLE_B } },
            ],
          },
        },
      ],
    });
    api.queryDatasets.mockResolvedValue({
      items: [
        { id: SEARCHABLE_A, permissions: ["searchdataset"] },
        { id: SEARCHABLE_B, permissions: ["searchdataset"] },
        { id: BROWSE_ONLY, permissions: ["browsedataset"] },
      ],
    });
  });

  afterEach(() => {
    api.sessionPrincipalId = null;
    sessionStorage.clear();
  });

  it("selects this tab's selection over the saved datasets", async () => {
    storeTab([SEARCHABLE_B]);
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_B]),
    );
  });

  it("keeps an emptied tab selection empty", async () => {
    storeTab([]);
    render(<ChatPageContent />);

    await waitFor(() => expect(api.queryDatasets).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lastChatProps().selectedDatasets).toEqual([]);
  });

  it("keeps a deselected dataset grey in its proposal: the filter still offers it", async () => {
    storeTab([SEARCHABLE_B]);
    api.queryMessages.mockResolvedValue({
      items: [
        {
          id: "m1",
          kind: 1,
          data: {
            kind: 1,
            payload: [
              { dataset: { id: SEARCHABLE_A } },
              { dataset: { id: SEARCHABLE_B } },
            ],
          },
        },
      ],
    });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().initialMessages?.[0]?.data.payload).toHaveLength(
        2,
      ),
    );
    expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_B]);
  });

  it("drops a tab dataset the user can't search any more, with the reopened notice", async () => {
    storeTab([SEARCHABLE_B, BROWSE_ONLY]);
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectionNotice).toMatch(/^1 dataset /),
    );
    expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_B]);
  });

  it("selects nothing when the check fails", async () => {
    storeTab([SEARCHABLE_B]);
    api.queryDatasets.mockRejectedValue(new Error("502"));
    render(<ChatPageContent />);

    await waitFor(() => expect(api.queryDatasets).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lastChatProps().selectedDatasets).toEqual([]);
  });

  it("ignores another user's tab selection", async () => {
    storeTab([SEARCHABLE_B], "user-2");
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );
  });

  it("stores every change once the conversation's selection is applied", async () => {
    render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );

    await act(async () =>
      lastChatProps().onSelectedDatasetsChange([SEARCHABLE_A, SEARCHABLE_B]),
    );
    expect(JSON.parse(stored() ?? "null")?.ids).toEqual([
      SEARCHABLE_A,
      SEARCHABLE_B,
    ]);

    await act(async () => lastChatProps().onSelectedDatasetsChange([]));
    expect(JSON.parse(stored() ?? "null")?.ids).toEqual([]);
  });

  it("stores nothing before the conversation's selection is applied", async () => {
    let answer: (value: unknown) => void = () => {};
    api.getConversation.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<ChatPageContent />);
    await waitFor(() => expect(api.getConversation).toHaveBeenCalled());

    await act(async () =>
      lastChatProps().onSelectedDatasetsChange([SEARCHABLE_B]),
    );

    expect(stored()).toBeNull();
    answer({ datasets: [] });
  });

  it("saves the selection a question is asked with to the conversation", async () => {
    render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );

    await act(async () => {
      await lastChatProps().saveSelection(CONV, [SEARCHABLE_A, SEARCHABLE_B]);
    });

    expect(api.getConversationDatasetLinks).toHaveBeenCalledExactlyOnceWith(
      CONV,
    );
    expect(api.patchConversationDatasets).toHaveBeenCalledExactlyOnceWith(
      CONV,
      [
        { id: null, datasetId: SEARCHABLE_A },
        { id: null, datasetId: SEARCHABLE_B },
      ],
      "tag-1",
    );
  });

  it("saves the selection to a conversation a new chat created earlier", async () => {
    params = {};
    render(<ChatPageContent />);

    await act(async () => {
      await lastChatProps().saveSelection(CONV, [SEARCHABLE_B]);
    });

    expect(api.patchConversationDatasets).toHaveBeenCalledExactlyOnceWith(
      CONV,
      [{ id: null, datasetId: SEARCHABLE_B }],
      "tag-1",
    );
  });

  it("keeps the selection of a first turn over older saved datasets", async () => {
    firstTurns.put({
      conversationId: CONV,
      messages: [],
      datasetIds: [SEARCHABLE_B],
    });
    render(<ChatPageContent />);
    await waitFor(() => expect(lastChatProps().isSelectionLoading).toBe(false));

    expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_B]);
    expect(JSON.parse(stored() ?? "null")?.ids).toEqual([SEARCHABLE_B]);
  });

  it("saves nothing before the conversation's selection is applied", async () => {
    let answer: (value: unknown) => void = () => {};
    api.getConversation.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<ChatPageContent />);
    await waitFor(() => expect(api.getConversation).toHaveBeenCalled());

    await act(async () => {
      await expect(lastChatProps().saveSelection(CONV, [])).resolves.toBe(
        false,
      );
    });

    expect(api.getConversationDatasetLinks).not.toHaveBeenCalled();
    expect(api.patchConversationDatasets).not.toHaveBeenCalled();
    answer({ datasets: [] });
  });

  it("saves nothing when the conversation could not be read", async () => {
    api.getConversation.mockRejectedValue(new Error("502"));
    render(<ChatPageContent />);
    await waitFor(() => expect(api.getConversation).toHaveBeenCalled());

    await act(async () => {
      await expect(lastChatProps().saveSelection(CONV, [])).resolves.toBe(
        false,
      );
    });

    expect(api.patchConversationDatasets).not.toHaveBeenCalled();
  });

  it("saves and stores nothing when the datasets could not be checked", async () => {
    api.queryDatasets.mockRejectedValue(new Error("502"));
    render(<ChatPageContent />);
    await waitFor(() => expect(api.queryDatasets).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));

    await act(async () => lastChatProps().onSelectedDatasetsChange([]));
    await act(async () => {
      await expect(lastChatProps().saveSelection(CONV, [])).resolves.toBe(
        false,
      );
    });

    expect(api.patchConversationDatasets).not.toHaveBeenCalled();
    expect(stored()).toBeNull();
  });

  it("tells Chat the selection is loading until the reopened conversation's datasets are checked", async () => {
    let answer: (value: unknown) => void = () => {};
    api.queryDatasets.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<ChatPageContent />);
    expect(lastChatProps().isSelectionLoading).toBe(true);
    await waitFor(() => expect(api.queryDatasets).toHaveBeenCalled());
    expect(lastChatProps().isSelectionLoading).toBe(true);

    await act(async () =>
      answer({ items: [{ id: SEARCHABLE_A, permissions: ["searchdataset"] }] }),
    );

    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );
    expect(lastChatProps().isSelectionLoading).toBe(false);
  });

  it.each([
    ["read", () => api.getConversation.mockRejectedValue(new Error("502"))],
    ["checked", () => api.queryDatasets.mockRejectedValue(new Error("502"))],
  ])(
    "stops loading when the reopened conversation can't be %s",
    async (_name, fail) => {
      fail();
      render(<ChatPageContent />);

      await waitFor(() =>
        expect(lastChatProps().isSelectionLoading).toBe(false),
      );
      expect(lastChatProps().selectedDatasets).toEqual([]);
    },
  );

  it("is loading again while the next conversation is checked", async () => {
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() => expect(lastChatProps().isSelectionLoading).toBe(false));

    api.queryDatasets.mockReturnValue(new Promise(() => {}));
    params = { conversationId: "c0ffee00-0000-4000-8000-0000000000d2" };
    rerender(<ChatPageContent />);

    expect(lastChatProps().isSelectionLoading).toBe(true);
  });

  it("does not wait for a forced selection (Weather or Math)", () => {
    api.getConversation.mockReturnValue(new Promise(() => {}));
    render(
      <ChatPageContent
        forcedDatasetIds={["9c8b7a65-4321-4def-90ab-cdef01234567"]}
      />,
    );

    expect(lastChatProps().isSelectionLoading).toBe(false);
  });

  it("says the conversation's datasets could not be loaded when the check fails", async () => {
    api.queryDatasets.mockRejectedValue(new Error("502"));
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectionNotice).toBe(REOPEN_FAILED_NOTICE),
    );
    expect(lastChatProps().selectedDatasets).toEqual([]);
  });

  it("treats a failed permission read as a failed check and saves nothing", async () => {
    api.getPrincipalPermissions.mockRejectedValue(new Error("down"));
    api.getConversation.mockResolvedValue({
      datasets: [{ dataset: { id: NO_PERMISSIONS } }],
      messages: [],
    });
    api.queryDatasets.mockResolvedValue({ items: [{ id: NO_PERMISSIONS }] });
    render(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectionNotice).toBe(REOPEN_FAILED_NOTICE),
    );
    expect(lastChatProps().selectedDatasets).toEqual([]);
    let saved: boolean | undefined;
    await act(async () => {
      saved = await lastChatProps().saveSelection(CONV, []);
    });
    expect(saved).toBe(false);
    expect(api.patchConversationDatasets).not.toHaveBeenCalled();
    expect(stored()).toBeNull();
  });

  it("shows no earlier conversation's notice once the next one's check fails", async () => {
    storeTab([BROWSE_ONLY]);
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectionNotice).toMatch(/^1 dataset /),
    );

    api.queryDatasets.mockRejectedValue(new Error("502"));
    params = { conversationId: "c0ffee00-0000-4000-8000-0000000000d2" };
    rerender(<ChatPageContent />);

    await waitFor(() =>
      expect(lastChatProps().selectionNotice).toBe(REOPEN_FAILED_NOTICE),
    );
  });

  it("keeps and saves a selection the user makes after a failed check", async () => {
    api.queryDatasets.mockRejectedValue(new Error("502"));
    render(<ChatPageContent />);
    await waitFor(() => expect(lastChatProps().isSelectionLoading).toBe(false));

    await act(async () =>
      lastChatProps().onSelectedDatasetsChange([SEARCHABLE_B]),
    );
    await act(async () => {
      await lastChatProps().saveSelection(CONV, [SEARCHABLE_B]);
    });

    expect(JSON.parse(stored() ?? "null")?.ids).toEqual([SEARCHABLE_B]);
    expect(api.patchConversationDatasets).toHaveBeenCalledWith(
      CONV,
      [{ id: null, datasetId: SEARCHABLE_B }],
      "tag-1",
    );
    expect(lastChatProps().selectionNotice).toBeUndefined();
  });

  it("ignores an earlier conversation's answer that arrives after the current one", async () => {
    const NEXT = "c0ffee00-0000-4000-8000-0000000000d2";
    let answerFirst: (value: unknown) => void = () => {};
    api.getConversation.mockReturnValueOnce(
      new Promise((resolve) => {
        answerFirst = resolve;
      }),
    );
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() => expect(api.getConversation).toHaveBeenCalledTimes(1));

    api.getConversation.mockResolvedValueOnce({
      datasets: [{ dataset: { id: SEARCHABLE_B } }],
      messages: [],
    });
    params = { conversationId: NEXT };
    rerender(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_B]),
    );

    await act(async () =>
      answerFirst({ datasets: [{ dataset: { id: SEARCHABLE_A } }] }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_B]);
    expect(lastChatProps().isSelectionLoading).toBe(false);
    await act(async () => {
      await expect(
        lastChatProps().saveSelection(NEXT, [SEARCHABLE_B]),
      ).resolves.toBe(true);
    });
  });

  it("drops the previous conversation's selection when the next one can't be checked", async () => {
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );

    api.queryDatasets.mockRejectedValue(new Error("502"));
    params = { conversationId: "c0ffee00-0000-4000-8000-0000000000d2" };
    rerender(<ChatPageContent />);

    await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(lastChatProps().selectedDatasets).toEqual([]));
  });

  it("saves nothing for a conversation other than the one applied", async () => {
    render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );

    await act(async () => {
      await expect(
        lastChatProps().saveSelection("c0ffee00-0000-4000-8000-0000000000ff", [
          SEARCHABLE_A,
        ]),
      ).resolves.toBe(false);
    });

    expect(api.patchConversationDatasets).not.toHaveBeenCalled();
  });

  it("changes nothing on screen when saving fails", async () => {
    api.patchConversationDatasets.mockRejectedValueOnce(new Error("502"));
    render(<ChatPageContent />);
    await waitFor(() =>
      expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_A]),
    );
    await act(async () =>
      lastChatProps().onSelectedDatasetsChange([SEARCHABLE_B]),
    );

    await act(async () => {
      await expect(
        lastChatProps().saveSelection(CONV, [SEARCHABLE_B]),
      ).resolves.toBe(false);
    });

    expect(api.patchConversationDatasets).toHaveBeenCalled();
    expect(lastChatProps().selectedDatasets).toEqual([SEARCHABLE_B]);
    expect(JSON.parse(stored() ?? "null")?.ids).toEqual([SEARCHABLE_B]);
  });

  it("saves nothing for a forced selection (Weather or Math)", async () => {
    const pinned = "9c8b7a65-4321-4def-90ab-cdef01234567";
    render(<ChatPageContent forcedDatasetIds={[pinned]} />);
    await waitFor(() => expect(api.getConversation).toHaveBeenCalled());

    expect(lastChatProps().saveSelection).toBeUndefined();
  });

  it("stores nothing for a forced selection (Weather or Math)", async () => {
    const pinned = "9c8b7a65-4321-4def-90ab-cdef01234567";
    render(<ChatPageContent forcedDatasetIds={[pinned]} />);
    await waitFor(() => expect(api.getConversation).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));

    await act(async () => lastChatProps().onSelectedDatasetsChange([]));

    expect(stored()).toBeNull();
    expect(lastChatProps().selectedDatasets).toEqual([pinned]);
  });
});
