import {
  act,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type ChatMessages from "@/components/ui/chat/ChatMessages";
import { storeConversationSelection } from "@/lib/chatSelection/conversationSelection";
import { gatewayErrorFromResponse } from "@/lib/gatewayError";
import { DATASETS_UNAVAILABLE, NO_DATASETS_MATCHED } from "@/lib/messageUtils";

type StoredMessage = {
  id: string;
  kind: number;
  createdAt: string;
  data: { payload: unknown };
};
type MessageQuery = {
  conversationIds: string[];
  kinds?: number[];
  Order: { Items: string[] };
  page: { Offset: number; Size: number };
};

const DATASETS = [
  { id: "ds-1", name: "Basel weather" },
  { id: "ds-2", name: "Basel rain" },
];
const QUESTION = "average rainfall in Basel";

let params: { conversationId?: string } = { conversationId: "conv-1" };
let flags = new Set(["datasetRecommendation"]);
let conversations: Record<string, StoredMessage[]> = {};
let isTotalKnown = true;
let confirmProposal: ((id: string) => void) | undefined;

/** Filters, orders, pages and counts like the Gateway's message query. */
const storedPage = (query: MessageQuery) => {
  const matching = query.conversationIds
    .flatMap((id) => conversations[id] ?? [])
    .filter((message) => query.kinds?.includes(message.kind) ?? true)
    .sort((a, b) => {
      for (const item of query.Order.Items) {
        const key = item.slice(1) as "createdAt" | "kind";
        if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
      }
      return 0;
    });
  const { Offset, Size } = query.page;
  return {
    items: matching.slice(Offset, Offset + Size),
    ...(isTotalKnown && { count: matching.length }),
  };
};

const router = { push: vi.fn(), replace: vi.fn() };
const searchParams = new URLSearchParams();
const api = {
  hasToken: true,
  sessionPrincipalId: "user-1",
  getPrincipalPermissions: async () => [],
  getConversation: async () => ({
    datasets: DATASETS.map((dataset) => ({ dataset })),
  }),
  queryDatasets: vi.fn(),
  queryMessages: vi.fn(),
  searchInDataExplore: vi.fn(),
  searchCrossDataset: vi.fn(),
  persistConversation: vi.fn(),
  persistConversationDeep: vi.fn(),
  getRecommendNextQueries: vi.fn(),
  getConversationDatasetLinks: async () => ({ eTag: "tag-1", links: [] }),
  patchConversationDatasets: async () => undefined,
};
const collections = {
  apiCollections: [],
  collections: [],
  extraCollections: [],
};

vi.mock("next/navigation", () => ({
  useParams: () => params,
  useSearchParams: () => searchParams,
  usePathname: () => "/chat",
  useRouter: () => router,
}));
vi.mock("@/hooks/useApi", () => ({ useApi: () => api }));
vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => collections,
}));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: (name: string) => flags.has(name),
}));
vi.mock("@/lib/scrollUtils", () => ({ scrollToBottom: vi.fn() }));
vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/ProtectedPage", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@ui/chat/ChatMessagesSkeleton", () => ({
  ChatMessagesSkeleton: () => <p>Loading messages</p>,
}));
vi.mock("@ui/chat/ChatMessages", async (importOriginal) => {
  const { default: Messages } = await importOriginal<{
    default: typeof ChatMessages;
  }>();
  return {
    default: (props: ComponentProps<typeof ChatMessages>) => {
      confirmProposal = props.onDatasetProposalConfirm;
      return <Messages {...props} />;
    },
  };
});

import { ChatPageContent } from "./ChatPageContent";

configure({ asyncUtilTimeout: 4000 });
vi.setConfig({ testTimeout: 15_000 });

const at = (second: number) =>
  new Date(Date.UTC(2026, 10, 20, 10, 0, second)).toISOString();
const discoveryQuestion = (second: number, id = `q-${second}`) => ({
  id,
  kind: 0,
  createdAt: at(second),
  data: { payload: { query: QUESTION } },
});
const proposal = (second: number, id = "proposal") => ({
  id,
  kind: 1,
  createdAt: at(second),
  data: { payload: DATASETS.map((dataset) => ({ dataset })) },
});
const question = (second: number) => ({
  id: `question-${second}`,
  kind: 2,
  createdAt: at(second),
  data: { payload: { question: QUESTION, datasetIds: ["ds-1"] } },
});
const answer = (second: number) => ({
  id: `answer-${second}`,
  kind: 3,
  createdAt: at(second),
  data: { payload: { entries: [] } },
});
const unrelated = (second: number, kind = 4) => ({
  id: `unrelated-${second}`,
  kind,
  createdAt: at(second),
  data: { payload: {} },
});
const openProposal = [discoveryQuestion(1), proposal(2)];
const fullPage = [
  ...Array.from({ length: 98 }, (_, i) => question(i)),
  discoveryQuestion(98),
  proposal(99),
];

const READ_FAILED =
  "We couldn't load this conversation. Reload the page to try again.";

const proposalButton = () =>
  screen.findByRole("button", { name: /^Answer from/ });

const requestsSettled = () =>
  waitFor(() => expect(screen.getByRole("textbox")).toBeEnabled());

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  params = { conversationId: "conv-1" };
  flags = new Set(["datasetRecommendation"]);
  conversations = {};
  isTotalKnown = true;
  api.queryMessages.mockImplementation(async (query) => storedPage(query));
  api.searchInDataExplore.mockResolvedValue({ result: { entries: [] } });
  api.queryDatasets.mockResolvedValue({
    items: DATASETS.map((dataset) => ({
      ...dataset,
      permissions: ["searchdataset"],
    })),
  });
});

describe("ChatPageContent – a reopened proposal", () => {
  it.each<[string, StoredMessage[], "open" | "answered", boolean?]>([
    ["nothing after it", openProposal, "open"],
    ["a later question alone", [...openProposal, question(3)], "answered"],
    ["a later answer alone", [...openProposal, answer(3)], "answered"],
    [
      "a later discovery question alone",
      [...openProposal, discoveryQuestion(3)],
      "answered",
    ],
    [
      "its own question at the same time",
      [proposal(1), discoveryQuestion(1)],
      "open",
    ],
    [
      "only unrelated records after it",
      [...openProposal, unrelated(3), unrelated(4, 5)],
      "open",
    ],
    [
      "an earlier proposal before it",
      [discoveryQuestion(1), proposal(2, "earlier"), question(3), answer(4)]
        .concat(discoveryQuestion(5))
        .concat(proposal(6)),
      "open",
    ],
    ["100 of 100 messages shown", fullPage, "open"],
    ["100 of 101 messages shown", [...fullPage, question(100)], "answered"],
    [
      "100 messages and an unrelated record",
      [...fullPage, unrelated(100)],
      "open",
    ],
    ["100 messages and no total", [...fullPage, question(100)], "open", false],
  ])("with %s", async (_name, stored, state, totalKnown = true) => {
    conversations = { "conv-1": stored };
    isTotalKnown = totalKnown;
    render(<ChatPageContent />);

    const button = await proposalButton();
    if (state === "open") await waitFor(() => expect(button).toBeEnabled());
    await act(async () => confirmProposal?.("proposal"));

    expect(api.searchInDataExplore).toHaveBeenCalledTimes(
      state === "open" ? 1 : 0,
    );
    expect(await proposalButton()).toBeDisabled();
    expect(screen.getAllByRole("checkbox")[0]).toBeEnabled();
  });

  it("is not called an empty search when its datasets cannot be checked", async () => {
    api.queryDatasets.mockRejectedValue(new Error("500"));
    conversations = { "conv-1": openProposal };
    render(<ChatPageContent />);

    expect(await screen.findByText(DATASETS_UNAVAILABLE)).toBeVisible();
    expect(screen.queryByText(NO_DATASETS_MATCHED)).toBeNull();
  });

  it.each([
    ["found nothing", [], NO_DATASETS_MATCHED, DATASETS_UNAVAILABLE],
    [
      "found only datasets that were removed or can't be searched now",
      DATASETS.map((dataset) => ({ dataset })),
      DATASETS_UNAVAILABLE,
      NO_DATASETS_MATCHED,
    ],
  ])(
    "has its own reply when the stored search %s",
    async (_name, payload, shown, hidden) => {
      api.queryDatasets.mockResolvedValue({
        items: [{ ...DATASETS[1], permissions: ["browsedataset"] }],
      });
      conversations = {
        "conv-1": [discoveryQuestion(1), { ...proposal(2), data: { payload } }],
      };
      render(<ChatPageContent />);

      expect(await screen.findByText(shown)).toBeVisible();
      expect(screen.queryByText(hidden)).toBeNull();
      expect(screen.queryByRole("button", { name: /^Answer from/ })).toBeNull();
    },
  );

  it("leaves the draft and a failed question behind when another conversation opens", async () => {
    conversations = { "conv-1": openProposal, "conv-2": [] };
    api.searchInDataExplore.mockRejectedValue(new Error("502"));
    const { rerender } = render(<ChatPageContent />);
    await waitFor(async () => expect(await proposalButton()).toBeEnabled());
    await userEvent.type(screen.getByRole("textbox"), "snow in Bern{Enter}");
    await screen.findByRole("alert");
    await userEvent.type(screen.getByRole("textbox"), "wind in");

    params = { conversationId: "conv-2" };
    rerender(<ChatPageContent />);

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.queryByText("snow in Bern")).toBeNull();
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("ignores a page of the previous conversation that arrives late", async () => {
    conversations = {
      "conv-1": [...fullPage, question(100)],
      "conv-2": openProposal,
    };
    let answerFirst = () => {};
    api.queryMessages.mockImplementationOnce(
      (query) =>
        new Promise((resolve) => {
          answerFirst = () => resolve(storedPage(query));
        }),
    );
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() => expect(api.queryMessages).toHaveBeenCalledTimes(1));

    params = { conversationId: "conv-2" };
    rerender(<ChatPageContent />);
    await waitFor(async () => expect(await proposalButton()).toBeEnabled());
    await act(async () => answerFirst());

    expect(await proposalButton()).toBeEnabled();
    expect(screen.getAllByText(QUESTION, { selector: "h2" })).toHaveLength(1);
  });
});

describe("ChatPageContent – a proposal in an open conversation", () => {
  const openConversation = async () => {
    conversations = { "conv-1": openProposal };
    const view = render(<ChatPageContent />);
    await waitFor(async () => expect(await proposalButton()).toBeEnabled());
    return view;
  };
  const ask = () =>
    userEvent.type(screen.getByRole("textbox"), `${QUESTION}{Enter}`);
  const row = (name: string) =>
    screen.getAllByRole("checkbox", { name: new RegExp(name) })[0];

  it("is answered by the same question typed again, even when that fails", async () => {
    await openConversation();
    api.searchInDataExplore.mockRejectedValue(new Error("502"));

    await ask();
    await requestsSettled();
    expect(await proposalButton()).toBeDisabled();
    await act(async () => confirmProposal?.("proposal"));

    expect(api.searchInDataExplore).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["another proposal", [{ ...DATASETS[0], permissions: ["searchdataset"] }]],
    ["no datasets", []],
  ])("is answered by a new question that finds %s", async (_name, found) => {
    await openConversation();
    api.searchCrossDataset.mockResolvedValue({
      result: found.map((dataset) => ({ dataset })),
    });
    await userEvent.click(row("Basel weather"));
    await userEvent.click(row("Basel rain"));

    await ask();
    await requestsSettled();
    if (found.length === 0) await userEvent.click(row("Basel weather"));
    await act(async () => confirmProposal?.("proposal"));

    expect(api.searchInDataExplore).not.toHaveBeenCalled();
    const button = await proposalButton();
    expect(button.hasAttribute("disabled")).toBe(found.length === 0);
  });

  it("can still be answered after a dataset search fails", async () => {
    await openConversation();
    api.searchCrossDataset.mockRejectedValue(new Error("502"));
    await userEvent.click(row("Basel weather"));
    await userEvent.click(row("Basel rain"));
    await userEvent.type(screen.getByRole("textbox"), "wind in Bern{Enter}");
    await screen.findByRole("alert");
    await requestsSettled();
    expect(await proposalButton()).toBeDisabled();

    await userEvent.click(row("Basel weather"));
    await userEvent.click(await proposalButton());
    await requestsSettled();

    expect(api.searchInDataExplore).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(api.searchInDataExplore.mock.calls[0])).toContain(
      QUESTION,
    );
    expect(screen.queryByText("wind in Bern")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await proposalButton()).toBeDisabled();
  });

  it("cannot be answered while a dataset search runs", async () => {
    await openConversation();
    let fail = (_error: Error) => {};
    api.searchCrossDataset.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    await userEvent.click(row("Basel weather"));
    await userEvent.click(row("Basel rain"));
    await ask();
    await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalled());

    expect(await proposalButton()).toBeDisabled();
    expect(row("Basel weather")).toBeDisabled();
    await act(async () => fail(new Error("502")));
  });

  it("drops the reopened notice for good once the selection changes", async () => {
    const LEFT_OUT = /from this conversation wasn't selected/;
    const found = { ...DATASETS[0], permissions: ["searchdataset"] };
    api.queryDatasets.mockResolvedValue({ items: [found] });
    api.searchCrossDataset.mockResolvedValue({ result: [{ dataset: found }] });
    await openConversation();
    expect(screen.getByText(LEFT_OUT)).toBeInTheDocument();
    await userEvent.click(row("Basel weather"));
    expect(screen.queryByText(LEFT_OUT)).toBeNull();

    await ask();
    await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalled());
    await requestsSettled();

    expect(row("Basel weather")).toBeChecked();
    expect(screen.queryByText(LEFT_OUT)).toBeNull();
  });

  const askBeforeHistoryLoads = async () => {
    let answerHistory = () => {};
    api.queryMessages.mockImplementationOnce(
      (query) =>
        new Promise((resolve) => {
          answerHistory = () => resolve(storedPage(query));
        }),
    );
    render(<ChatPageContent />);
    await requestsSettled();
    await ask();
    await requestsSettled();
    return () => act(async () => answerHistory());
  };

  it("is answered by a question sent before the history loads", async () => {
    conversations = { "conv-1": openProposal };
    const loadHistory = await askBeforeHistoryLoads();

    await loadHistory();

    expect(await proposalButton()).toBeDisabled();
  });

  it.each([
    ["fails", "open", () => Promise.reject(new Error("502"))],
    ["finds nothing", "answered", () => Promise.resolve({ result: [] })],
  ])(
    "when a search sent before the history loads %s, is %s",
    async (_name, state, search) => {
      storeConversationSelection("conv-1", api.sessionPrincipalId, []);
      api.searchCrossDataset.mockImplementation(search);
      conversations = { "conv-1": openProposal };
      const loadHistory = await askBeforeHistoryLoads();

      await loadHistory();
      await userEvent.click(row("Basel weather"));

      const button = await proposalButton();
      expect(button.hasAttribute("disabled")).toBe(state === "answered");
    },
  );

  it("stays open when it was found before the history that includes it loads", async () => {
    storeConversationSelection("conv-1", api.sessionPrincipalId, []);
    api.searchCrossDataset.mockResolvedValue({
      result: DATASETS.map((dataset) => ({
        dataset: { ...dataset, permissions: ["searchdataset"] },
      })),
    });
    const loadHistory = await askBeforeHistoryLoads();
    const createdAt = new Date().toISOString();
    conversations = {
      "conv-1": [
        ...openProposal,
        { ...discoveryQuestion(3), createdAt },
        { ...proposal(3, "newest"), createdAt },
      ],
    };

    await loadHistory();

    expect(await proposalButton()).toBeEnabled();
  });

  it("can be confirmed again after a failure, then stays answered while its rows work", async () => {
    await openConversation();
    let fail = (_error: Error) => {};
    api.searchInDataExplore.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );

    await userEvent.click(await proposalButton());
    expect(await proposalButton()).toBeDisabled();
    await act(async () => confirmProposal?.("proposal"));
    expect(api.searchInDataExplore).toHaveBeenCalledTimes(1);

    await act(async () => fail(new Error("502")));
    expect(await proposalButton()).toBeEnabled();

    await userEvent.click(await proposalButton());
    await requestsSettled();
    await userEvent.click(row("Basel rain"));

    expect(row("Basel rain")).not.toBeChecked();
    expect(await proposalButton()).toHaveTextContent(
      "Answer from the selected dataset",
    );
    expect(await proposalButton()).toBeDisabled();
    expect(api.searchInDataExplore).toHaveBeenCalledTimes(2);
  });

  it("follows the stored history after a lost response, without sending again", async () => {
    const { rerender } = await openConversation();
    api.searchInDataExplore.mockRejectedValue(new Error("timeout"));
    await userEvent.click(await proposalButton());
    await waitFor(async () => expect(await proposalButton()).toBeEnabled());

    conversations = { "conv-1": [...openProposal, question(3), answer(4)] };
    api.hasToken = false;
    rerender(<ChatPageContent />);
    api.hasToken = true;
    rerender(<ChatPageContent />);

    await waitFor(async () => expect(await proposalButton()).toBeDisabled());
    expect(api.searchInDataExplore).toHaveBeenCalledTimes(1);
  });
});

describe("ChatPageContent – the first turn while its conversation opens", () => {
  const ANSWER = "Rainfall is 842 mm a year.";
  const inDataResponse = {
    result: {
      question: QUESTION,
      status: 0,
      entries: [{ status: 0, result: { kind: 2, markdown: ANSWER } }],
    },
  };
  const NOT_PROPOSED = /weren't proposed|wasn't proposed/;
  const LATE = 30;
  const storedProposal = [
    { ...discoveryQuestion(LATE), createdAt: at(LATE) },
    proposal(LATE),
  ];

  beforeEach(() => {
    params = {};
    api.persistConversation.mockResolvedValue({ id: "conv-1" });
    api.persistConversationDeep.mockResolvedValue({ id: "conv-1" });
    api.getRecommendNextQueries.mockResolvedValue({ result: [] });
    api.searchCrossDataset.mockResolvedValue({
      result: DATASETS.map((dataset) => ({
        dataset: { ...dataset, permissions: ["searchdataset"] },
      })),
    });
  });

  const askFirst = async (forcedDatasetIds?: string[]) => {
    const view = render(
      <ChatPageContent forcedDatasetIds={forcedDatasetIds} />,
    );
    await userEvent.type(screen.getByRole("textbox"), `${QUESTION}{Enter}`);
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledExactlyOnceWith("/chat/conv-1"),
    );
    view.unmount();
    params = { conversationId: "conv-1" };
  };
  const holdHistory = () => {
    let settle = { answer: () => {}, fail: (_error: unknown) => {} };
    api.queryMessages.mockImplementationOnce(
      (query) =>
        new Promise((resolve, reject) => {
          settle = { answer: () => resolve(storedPage(query)), fail: reject };
        }),
    );
    return {
      answer: () => act(async () => settle.answer()),
      fail: (error: unknown) => act(async () => settle.fail(error)),
    };
  };
  const bubbles = () =>
    screen.queryAllByText(QUESTION, { ignore: "h1, h2, [role=textbox] *" });
  const expectNoGap = () => {
    expect(screen.queryByText("Loading messages")).toBeNull();
    expect(screen.queryByText("New Chat")).toBeNull();
  };

  it.each<[string, string[] | undefined, () => void, string]>([
    ["a proposal", undefined, () => {}, "These 2 datasets look relevant"],
    [
      "an answer",
      ["ds-1"],
      () => api.searchInDataExplore.mockResolvedValue(inDataResponse),
      ANSWER,
    ],
    [
      "an empty search",
      undefined,
      () => api.searchCrossDataset.mockResolvedValue({ result: [] }),
      NO_DATASETS_MATCHED,
    ],
  ])("shows %s from the first render", async (_name, forced, given, reply) => {
    given();
    await askFirst(forced);

    const firstRender = renderToString(<ChatPageContent />);
    expect(firstRender).toContain(QUESTION);
    expect(firstRender).toContain(reply);

    holdHistory();
    render(<ChatPageContent />);
    await act(async () => {});
    expect(bubbles()).toHaveLength(1);
    expect(screen.getByText(new RegExp(reply))).toBeVisible();
    expectNoGap();
    await requestsSettled();
  });

  it("keeps the notice about found datasets that cannot be searched", async () => {
    api.searchCrossDataset.mockResolvedValue({
      result: [
        ...DATASETS.map((dataset) => ({
          dataset: { ...dataset, permissions: ["searchdataset"] },
        })),
        { dataset: { id: "ds-3", permissions: ["browsedataset"] } },
      ],
    });
    await askFirst();
    conversations = { "conv-1": storedProposal };
    const history = holdHistory();
    render(<ChatPageContent />);

    expect(await screen.findByText(NOT_PROPOSED)).toBeInTheDocument();
    await history.answer();
    await waitFor(async () => expect(await proposalButton()).toBeEnabled());
    expect(screen.getByText(NOT_PROPOSED)).toBeInTheDocument();
  });

  const searchable = DATASETS.map((dataset) => ({
    dataset: { ...dataset, permissions: ["searchdataset"] },
  }));
  const leftOut = {
    dataset: { id: "ds-3", permissions: ["browsedataset"] },
  };

  it.each([
    ["nothing", [leftOut], []],
    [
      "the same datasets and leaves none out",
      [...searchable, leftOut],
      searchable,
    ],
  ])(
    "drops that notice when the next search finds %s",
    async (_name, first, next) => {
      api.searchCrossDataset.mockResolvedValue({ result: first });
      await askFirst();
      render(<ChatPageContent />);
      expect(await screen.findByText(NOT_PROPOSED)).toBeInTheDocument();
      await requestsSettled();
      for (const checkbox of screen.queryAllByRole("checkbox")) {
        await userEvent.click(checkbox);
        expect(screen.queryByText(NOT_PROPOSED)).toBeNull();
      }

      api.searchCrossDataset.mockResolvedValue({ result: next });
      await userEvent.type(screen.getByRole("textbox"), "wind in Bern{Enter}");
      await waitFor(() =>
        expect(api.searchCrossDataset).toHaveBeenCalledTimes(2),
      );
      await requestsSettled();

      expect(screen.queryByText(NOT_PROPOSED)).toBeNull();
    },
  );

  it("keeps the same reply when nothing found can be searched", async () => {
    api.searchCrossDataset.mockResolvedValue({
      result: DATASETS.map((dataset) => ({
        dataset: { ...dataset, permissions: ["browsedataset"] },
      })),
    });
    api.queryDatasets.mockResolvedValue({ items: [] });
    await askFirst();
    conversations = { "conv-1": storedProposal };
    const history = holdHistory();
    render(<ChatPageContent />);
    expect(await screen.findByText(DATASETS_UNAVAILABLE)).toBeVisible();
    await history.answer();

    expect(bubbles()).toHaveLength(1);
    expect(screen.getByText(DATASETS_UNAVAILABLE)).toBeVisible();
    expect(screen.queryByText(NO_DATASETS_MATCHED)).toBeNull();
  });

  it("asks the next question in the same conversation after an empty search", async () => {
    api.searchCrossDataset.mockResolvedValue({ result: [] });
    await askFirst();
    render(<ChatPageContent />);
    await requestsSettled();
    const created =
      api.persistConversation.mock.calls.length +
      api.persistConversationDeep.mock.calls.length;
    await userEvent.type(screen.getByRole("textbox"), "wind in Bern{Enter}");

    await waitFor(() =>
      expect(api.searchCrossDataset).toHaveBeenCalledTimes(2),
    );
    expect(JSON.stringify(api.searchCrossDataset.mock.calls[1])).toContain(
      "conv-1",
    );
    expect(created).toBe(1);
    expect(
      api.persistConversation.mock.calls.length +
        api.persistConversationDeep.mock.calls.length,
    ).toBe(1);
  });

  it("is replaced by the stored conversation, however long discovery took", async () => {
    await askFirst();
    conversations = { "conv-1": storedProposal };
    const history = holdHistory();
    render(<ChatPageContent />);
    await act(async () => {});

    expect(await proposalButton()).toBeDisabled();
    expect(screen.getAllByRole("checkbox")[0]).toBeChecked();
    await act(async () => confirmProposal?.("proposal"));
    await history.answer();

    expect(bubbles()).toHaveLength(1);
    expect(screen.getAllByText(/^These 2 datasets look/)).toHaveLength(1);
    await waitFor(async () => expect(await proposalButton()).toBeEnabled());
    expectNoGap();
  });

  it("stays, and can be answered, when the stored conversation is still empty", async () => {
    await askFirst();
    render(<ChatPageContent />);
    await waitFor(async () => expect(await proposalButton()).toBeEnabled());

    expect(bubbles()).toHaveLength(1);
    expectNoGap();
  });

  it("keeps a question added before the stored conversation arrives", async () => {
    await askFirst();
    conversations = { "conv-1": storedProposal };
    api.searchInDataExplore.mockResolvedValue(inDataResponse);
    const history = holdHistory();
    render(<ChatPageContent />);
    await waitFor(() => expect(screen.getByRole("textbox")).toBeEnabled());
    await userEvent.type(screen.getByRole("textbox"), "and in Bern?{Enter}");
    await screen.findByText(ANSWER);
    await history.answer();

    expect(bubbles()).toHaveLength(1);
    const added = screen.getByText("and in Bern?");
    expect(
      bubbles()[0].compareDocumentPosition(added) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText(ANSWER)).toBeVisible();
  });

  it("is not shown in another conversation, nor kept for later", async () => {
    await askFirst();
    params = { conversationId: "conv-2" };
    holdHistory();
    const other = render(<ChatPageContent />);
    await act(async () => {});
    expect(bubbles()).toHaveLength(0);
    expect(screen.getByText("Loading messages")).toBeVisible();
    other.unmount();

    params = { conversationId: "conv-1" };
    holdHistory();
    render(<ChatPageContent />);
    await act(async () => {});
    expect(bubbles()).toHaveLength(0);
    expect(screen.getByText("Loading messages")).toBeVisible();
  });

  it("asks for suggestions once", async () => {
    flags = new Set(["datasetRecommendation", "questionRecommendation"]);
    await askFirst();
    conversations = { "conv-1": storedProposal };
    const history = holdHistory();
    render(<ChatPageContent />);
    await act(async () => {});
    await history.answer();

    await waitFor(() =>
      expect(api.getRecommendNextQueries).toHaveBeenCalledTimes(1),
    );
  });

  it("stays usable, with the error under it, when the stored conversation cannot be read", async () => {
    await askFirst();
    const history = holdHistory();
    render(<ChatPageContent />);
    await act(async () => {});
    await history.fail(gatewayErrorFromResponse(500, undefined));

    expect(bubbles()).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(READ_FAILED);
    await requestsSettled();
    expect(await proposalButton()).toBeEnabled();
    expectNoGap();
  });
});

describe("ChatPageContent – a conversation that cannot be read", () => {
  const failRead = (error: unknown) =>
    api.queryMessages.mockRejectedValueOnce(error);
  const commonBody = (visibility: string) => ({
    code: 123,
    message: "Conversations are closed for maintenance.",
    visibility,
    correlationId: "1f8ceb2a-5599-4583-ae69-4bd497afbe0c",
  });

  it("shows the fixed copy with the reference in place of the skeleton", async () => {
    failRead(gatewayErrorFromResponse(500, commonBody("system")));
    render(<ChatPageContent />);

    expect(await screen.findByRole("alert")).toHaveTextContent(READ_FAILED);
    expect(screen.queryByText("Loading messages")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Show error details" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "1f8ceb2a-5599-4583-ae69-4bd497afbe0c",
    );
  });

  it.each([
    [
      "the Gateway's message for users",
      gatewayErrorFromResponse(500, commonBody("user")),
      "Conversations are closed for maintenance.",
    ],
    [
      "the fixed copy without a response",
      new TypeError("fetch failed"),
      READ_FAILED,
    ],
  ])("shows %s", async (_name, error, text) => {
    failRead(error);
    render(<ChatPageContent />);

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
  });

  it("ignores a late failure of the conversation left behind", async () => {
    conversations = { "conv-2": openProposal };
    let failFirst = () => {};
    api.queryMessages.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failFirst = () => reject(new Error("502"));
        }),
    );
    const { rerender } = render(<ChatPageContent />);
    await waitFor(() => expect(api.queryMessages).toHaveBeenCalledTimes(1));
    params = { conversationId: "conv-2" };
    rerender(<ChatPageContent />);
    await proposalButton();
    await act(async () => failFirst());

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears the error once another conversation is read", async () => {
    conversations = { "conv-2": openProposal };
    failRead(new Error("502"));
    const { rerender } = render(<ChatPageContent />);
    await screen.findByRole("alert");
    params = { conversationId: "conv-2" };
    rerender(<ChatPageContent />);

    await proposalButton();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
