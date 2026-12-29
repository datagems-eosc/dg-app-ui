import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type ChatMessages from "@/components/ui/chat/ChatMessages";
import { storeConversationSelection } from "@/lib/chatSelection/conversationSelection";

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

let params = { conversationId: "conv-1" };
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
  queryDatasets: async () => ({
    items: DATASETS.map((dataset) => ({
      ...dataset,
      permissions: ["searchdataset"],
    })),
  }),
  queryMessages: vi.fn(),
  searchInDataExplore: vi.fn(),
  searchCrossDataset: vi.fn(),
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
  useFeatureFlag: (name: string) => name === "datasetRecommendation",
}));
vi.mock("@/lib/scrollUtils", () => ({ scrollToBottom: vi.fn() }));
vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/ProtectedPage", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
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

const proposalButton = () =>
  screen.findByRole("button", { name: /^Answer from/ });

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  params = { conversationId: "conv-1" };
  conversations = {};
  isTotalKnown = true;
  api.queryMessages.mockImplementation(async (query) => storedPage(query));
  api.searchInDataExplore.mockResolvedValue({ result: { entries: [] } });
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
  const requestsSettled = () =>
    waitFor(() => expect(screen.getByRole("textbox")).toBeEnabled());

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
