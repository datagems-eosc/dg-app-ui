import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type React from "react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gatewayErrorFromResponse } from "@/lib/gatewayError";
import {
  CORRELATION_ID,
  upstreamFailureBody,
} from "@/lib/gatewayError.fixtures";

const push = vi.fn();
const address = vi.hoisted(() => ({ params: new URLSearchParams() }));
const picker = vi.hoisted(() => ({
  collection: { id: "col-7", name: "Weather" } as Record<string, unknown>,
}));
const router = { push, replace: vi.fn() };
const collectionsState = vi.hoisted(() => ({
  apiCollections: [] as Record<string, unknown>[],
}));

const api: Record<string, unknown> & {
  persistConversation: ReturnType<typeof vi.fn>;
  searchCrossDataset: ReturnType<typeof vi.fn>;
  searchInDataExplore: ReturnType<typeof vi.fn>;
} = {
  hasToken: true,
  sessionPrincipalId: null,
  persistConversation: vi.fn(),
  searchCrossDataset: vi.fn(),
  searchInDataExplore: vi.fn(),
};
const apiProxy = new Proxy(api, {
  get(target, key: string) {
    if (!(key in target)) target[key] = vi.fn().mockResolvedValue({});
    return target[key];
  },
});

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/chat",
  useSearchParams: () => address.params,
}));
const flags = vi.hoisted(() => ({ on: new Set<string>() }));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: (id: string) => flags.on.has(id),
}));
vi.mock("@/hooks/useApi", () => ({ useApi: () => apiProxy }));
vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => ({
    apiCollections: collectionsState.apiCollections,
    collections: [],
    extraCollections: [],
    isLoading: false,
  }),
}));
vi.mock("@ui/chat/ChatInput", () => ({
  ChatInput: (props: {
    value: string;
    onChange: (v: string) => void;
    onSend: (e?: unknown) => void;
    onSelectCollection?: (c: unknown) => void;
    selectedCollection?: { name?: string } | null;
    placeholder?: string;
    error?: { text: string; reference?: string } | null;
    isLoading?: boolean;
    disabled?: boolean;
    selection?: { count: number | undefined; onOpen: () => void };
  }) => (
    <div>
      {props.error ? <p>Input error: {props.error.text}</p> : null}
      {props.error?.reference ? (
        <p>{`reference ${props.error.reference}`}</p>
      ) : null}
      {props.isLoading ? <p>Sending...</p> : null}
      {props.disabled ? <p>Input locked</p> : null}
      {props.selectedCollection ? (
        <p>Collection: {props.selectedCollection.name}</p>
      ) : null}
      <button
        type="button"
        onClick={() => props.onSelectCollection?.(picker.collection)}
      >
        Pick collection
      </button>
      {props.selection ? (
        <button type="button" onClick={props.selection.onOpen}>
          {`${props.selection.count} selected in chat`}
        </button>
      ) : null}
      <input
        aria-label="Message"
        placeholder={props.placeholder}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
      <button type="button" onClick={props.onSend}>
        Send
      </button>
    </div>
  ),
}));
vi.mock("@ui/chat/ChatMessages", () => ({
  default: ({
    messages,
    failedQuestion,
    pendingStep,
    onDatasetProposalConfirm,
    onDatasetProposalToggle,
    selectedDatasetIds,
    isRequestPending,
    onSourcesClick,
  }: {
    messages: {
      id: string;
      content: string;
      sources?: number;
      recommendations?: string[];
      recommendationsLoading?: boolean;
      datasetProposal?: { id: string; title: string; headline?: string }[];
      datasetProposalSubmitting?: boolean;
      datasetProposalResolved?: boolean;
    }[];
    failedQuestion?: {
      id: string;
      error: { text: string; reference?: string };
    };
    pendingStep?: string;
    onDatasetProposalConfirm?: (id: string) => void;
    onDatasetProposalToggle?: (id: string, title: string) => void;
    selectedDatasetIds?: string[];
    isRequestPending?: boolean;
    onSourcesClick?: (id: string) => void;
  }) => (
    <ul>
      <li>Selected: {selectedDatasetIds?.join(", ")}</li>
      {messages.map((m) => (
        <li key={m.id}>
          {m.content}
          {m.recommendations?.map((r) => (
            <span key={r}>Suggestion: {r}</span>
          ))}
          {m.recommendations ? <span>Suggestions settled</span> : null}
          {m.recommendationsLoading ? <span>Suggestions loading</span> : null}
          {m.datasetProposal?.map((d) => (
            <span key={d.id}>Proposed: {d.title}</span>
          ))}
          {m.datasetProposal?.map((d) =>
            d.headline === undefined ? null : (
              <span key={`headline-${d.id}`}>
                Headline of {d.title}: {d.headline}
              </span>
            ),
          )}
          {m.datasetProposal?.map((d) => (
            <button
              key={`toggle-${d.id}`}
              type="button"
              onClick={() => onDatasetProposalToggle?.(d.id, d.title)}
            >
              Toggle {d.title}
            </button>
          ))}
          {m.datasetProposal ? (
            <button
              type="button"
              disabled={
                m.datasetProposalSubmitting ||
                m.datasetProposalResolved ||
                isRequestPending
              }
              onClick={() => onDatasetProposalConfirm?.(m.id)}
            >
              Use these datasets
            </button>
          ) : null}
          {m.sources ? (
            <button type="button" onClick={() => onSourcesClick?.(m.id)}>
              Sources
            </button>
          ) : null}
          {failedQuestion?.id === m.id ? (
            <p role="alert">
              {failedQuestion.error.text}
              {failedQuestion.error.reference
                ? ` reference ${failedQuestion.error.reference}`
                : null}
            </p>
          ) : null}
        </li>
      ))}
      {pendingStep ? <li>Working: {pendingStep}</li> : null}
    </ul>
  ),
}));
vi.mock("@ui/chat/ChatInitialView", () => ({
  default: ({ hasSelectedDatasets }: { hasSelectedDatasets?: boolean }) =>
    hasSelectedDatasets ? <p>Empty view with datasets</p> : null,
}));
vi.mock("@ui/chat/ChatMessagesSkeleton", () => ({
  ChatMessagesSkeleton: () => null,
}));
vi.mock("../SelectedDatasetsPanel", () => ({
  default: ({
    selectedDatasetIds,
    datasets,
    selectedDatasetNamesMap = {},
    notice,
    onDeselectAll,
    onRemoveDataset,
    hideRemoveDataset,
    isRemoveDisabled,
    onAddDatasets,
    isAddDisabled,
    onClose,
  }: {
    selectedDatasetIds: string[];
    datasets: { id: string; name?: string; title?: string }[];
    selectedDatasetNamesMap?: Record<string, string>;
    notice?: React.ReactNode;
    onDeselectAll?: () => void;
    onRemoveDataset?: (id: string) => void;
    hideRemoveDataset?: boolean;
    isRemoveDisabled?: boolean;
    onAddDatasets?: () => void;
    isAddDisabled?: boolean;
    onClose?: () => void;
  }) => (
    <>
      <button type="button" onClick={onClose}>
        Close panel
      </button>
      {onAddDatasets ? (
        <button type="button" disabled={isAddDisabled} onClick={onAddDatasets}>
          Add datasets
        </button>
      ) : null}
      {notice == null ? null : <div role="status">{notice}</div>}
      <ul aria-label="Selected datasets panel">
        {selectedDatasetIds.map((id) => {
          const found = datasets.find((d) => d.id === id);
          return (
            <li key={id}>
              {found ? `Details: ${id}` : `Missing: ${id}`}
              {selectedDatasetNamesMap[id]
                ? ` Named: ${selectedDatasetNamesMap[id]}`
                : null}
              {onRemoveDataset && !hideRemoveDataset ? (
                <button
                  type="button"
                  disabled={isRemoveDisabled}
                  onClick={() => onRemoveDataset(id)}
                >
                  Remove {id}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {onDeselectAll ? (
        <button
          type="button"
          disabled={isRemoveDisabled}
          onClick={onDeselectAll}
        >
          Deselect All
        </button>
      ) : null}
    </>
  ),
}));
vi.mock("./ChatDatasetPicker", () => ({
  default: ({
    alreadyInChat,
    isAddDisabled,
    onAdd,
    onClose,
  }: {
    alreadyInChat: readonly string[];
    isAddDisabled: boolean;
    onAdd: (datasets: { id: string; title: string }[]) => void;
    onClose: () => void;
  }) => (
    <div role="dialog" aria-label="Add datasets">
      <p>Already in chat: {alreadyInChat.join(", ")}</p>
      <button
        type="button"
        disabled={isAddDisabled}
        onClick={() => {
          onAdd([
            { id: "ds-m", title: "Snow" },
            { id: "ds-n", title: "Wind" },
          ]);
          onClose();
        }}
      >
        Confirm picks
      </button>
      <button type="button" onClick={onClose}>
        Cancel picks
      </button>
    </div>
  ),
}));

import { forgetGlobalPermissions } from "@/lib/chatSelection/globalPermissions";
import { firstTurns } from "@/lib/firstTurns";
import { handoffStore } from "@/lib/intentRouting/handoffStore";
import { requestNewChat } from "@/lib/newChatRequest";
import Chat from "./Chat";

const crossDatasetResult = {
  result: [
    {
      dataset: {
        id: "ds-1",
        code: "c",
        name: "Basel weather",
        permissions: ["searchdataset"],
      },
    },
  ],
};

const NO_DATASETS_MATCHED =
  "No datasets matched your question. Try rephrasing it or ask about another topic.";

const renderChat = (props: Partial<React.ComponentProps<typeof Chat>> = {}) =>
  render(
    <Chat
      selectedDatasets={[]}
      onSelectedDatasetsChange={vi.fn()}
      conversationId={null}
      initialMessages={undefined}
      {...props}
    />,
  );

function StatefulChat(props: Partial<React.ComponentProps<typeof Chat>>) {
  const [selected, setSelected] = useState<string[]>(
    props.selectedDatasets ?? [],
  );
  return (
    <Chat
      conversationId={null}
      initialMessages={undefined}
      {...props}
      selectedDatasets={selected}
      onSelectedDatasetsChange={setSelected}
    />
  );
}

describe("Chat – first question without datasets", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.persistConversation.mockResolvedValue({ id: "conv-1" });
    api.searchCrossDataset.mockResolvedValue(crossDatasetResult);
  });

  it("creates one conversation, discovers with the typed text and proposes datasets", async () => {
    renderChat();
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "average rainfall in Basel" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });

    await waitFor(() => expect(push).toHaveBeenCalledWith("/chat/conv-1"));
    expect(api.persistConversation).toHaveBeenCalledTimes(1);
    expect(api.persistConversation.mock.calls[0][0]).toEqual({
      name: "average rainfall in Basel",
    });
    expect(api.searchCrossDataset).toHaveBeenCalledTimes(1);
    expect(api.searchCrossDataset.mock.calls[0][0]).toMatchObject({
      query: "average rainfall in Basel",
      conversationOptions: {
        conversationId: "conv-1",
        autoCreateConversation: false,
      },
    });
    expect(screen.getByText("average rainfall in Basel")).toBeInTheDocument();
    expect(
      screen.getByText(
        "This dataset looks relevant to your question. Use it to answer?",
      ),
    ).toBeInTheDocument();
  });

  const ask = async (text = "average rainfall in Basel") => {
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: text },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
  };

  it("asks discovery for the caller's search grant on each proposed dataset", async () => {
    renderChat();
    await ask();

    await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalled());
    const fields: string[] =
      api.searchCrossDataset.mock.calls[0][0].project.fields;
    expect(fields).toContain("dataset.permissions.searchDataset");
    expect(fields.filter((f) => f.includes("permissions"))).toEqual([
      "dataset.permissions.searchDataset",
    ]);
  });

  it("asks discovery for each dataset's headline and nothing else new", async () => {
    renderChat();
    await ask();

    await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalled());
    expect(api.searchCrossDataset.mock.calls[0][0].project.fields).toEqual([
      "conversationId",
      "content",
      "useCase",
      "dataset.id",
      "dataset.code",
      "dataset.name",
      "dataset.headline",
      "dataset.permissions.searchDataset",
      "sourceId",
      "chunkId",
      "language",
      "distance",
    ]);
  });

  it("carries each proposed dataset's headline, leaving out a missing or blank one", async () => {
    api.searchCrossDataset.mockResolvedValue({
      result: [
        {
          dataset: {
            id: "ds-1",
            name: "Basel weather",
            headline: "Hourly weather observations for Basel since 1990",
            permissions: ["searchdataset"],
          },
        },
        {
          dataset: {
            id: "ds-2",
            name: "Rainfall",
            headline: "   ",
            permissions: ["searchdataset"],
          },
        },
        {
          dataset: {
            id: "ds-3",
            name: "Wind",
            permissions: ["searchdataset"],
          },
        },
      ],
    });
    renderChat();
    await ask();

    expect(
      await screen.findByText(
        "Headline of Basel weather: Hourly weather observations for Basel since 1990",
      ),
    ).toBeVisible();
    expect(screen.getByText("Proposed: Rainfall")).toBeVisible();
    expect(screen.getByText("Proposed: Wind")).toBeVisible();
    expect(screen.queryByText(/^Headline of Rainfall/)).toBeNull();
    expect(screen.queryByText(/^Headline of Wind/)).toBeNull();
  });

  it("proposes and selects only the datasets the user may search", async () => {
    const onSelectedDatasetsChange = vi.fn();
    api.searchCrossDataset.mockResolvedValue({
      result: [
        {
          dataset: {
            id: "ds-browse",
            name: "Browse only",
            permissions: ["browsedataset"],
          },
        },
        {
          dataset: {
            id: "ds-1",
            name: "Basel weather",
            permissions: ["searchdataset"],
          },
        },
        { dataset: { id: "ds-none", name: "No grant data" } },
      ],
    });
    renderChat({ onSelectedDatasetsChange });
    await ask();

    expect(await screen.findByText("Proposed: Basel weather")).toBeVisible();
    expect(screen.queryByText("Proposed: Browse only")).toBeNull();
    expect(screen.queryByText("Proposed: No grant data")).toBeNull();
    expect(onSelectedDatasetsChange).toHaveBeenLastCalledWith(["ds-1"]);
  });

  it("neither proposes nor selects a found dataset without an id or a name", async () => {
    const onSelectedDatasetsChange = vi.fn();
    api.searchCrossDataset.mockResolvedValue({
      result: [
        { dataset: { id: "ds-unnamed", permissions: ["searchdataset"] } },
        crossDatasetResult.result[0],
        { dataset: { name: "No id", permissions: ["searchdataset"] } },
      ],
    });
    renderChat({ onSelectedDatasetsChange });
    await ask();

    expect(await screen.findByText("Proposed: Basel weather")).toBeVisible();
    expect(screen.getAllByText(/^Proposed: /)).toHaveLength(1);
    expect(onSelectedDatasetsChange).toHaveBeenLastCalledWith(["ds-1"]);
  });

  it("replies that nothing matched when every searchable one lacks an id or a name", async () => {
    const onSelectedDatasetsChange = vi.fn();
    api.searchCrossDataset.mockResolvedValue({
      result: [
        { dataset: { id: "ds-unnamed", permissions: ["searchdataset"] } },
        { dataset: { name: "No id", permissions: ["searchdataset"] } },
      ],
    });
    renderChat({ onSelectedDatasetsChange });
    await ask();

    expect(await screen.findByText(NO_DATASETS_MATCHED)).toBeVisible();
    expect(screen.queryByText(/^Input error/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Use these datasets" }),
    ).toBeNull();
    expect(onSelectedDatasetsChange).not.toHaveBeenCalled();
  });

  it("proposes datasets without own grant when the user may search globally", async () => {
    forgetGlobalPermissions();
    api.sessionPrincipalId = "user-1";
    api.getPrincipalPermissions = vi.fn().mockResolvedValue(["SearchDataset"]);
    api.searchCrossDataset.mockResolvedValue({
      result: [
        { dataset: { id: "ds-none", name: "No grant data" } },
        {
          dataset: {
            id: "ds-browse",
            name: "Browse only",
            permissions: ["browsedataset"],
          },
        },
      ],
    });
    const onSelectedDatasetsChange = vi.fn();
    try {
      renderChat({ onSelectedDatasetsChange });
      await ask();

      expect(await screen.findByText("Proposed: No grant data")).toBeVisible();
      expect(screen.getByText("Proposed: Browse only")).toBeVisible();
      expect(onSelectedDatasetsChange).toHaveBeenLastCalledWith([
        "ds-none",
        "ds-browse",
      ]);
    } finally {
      api.sessionPrincipalId = null;
    }
  });

  it("counts each dataset left out of the proposal once", async () => {
    const browseOnly = {
      dataset: {
        id: "ds-browse",
        name: "Browse only",
        permissions: ["browsedataset"],
      },
    };
    api.searchCrossDataset.mockResolvedValue({
      result: [
        browseOnly,
        crossDatasetResult.result[0],
        browseOnly,
        { dataset: { id: "ds-none", name: "No grant data" } },
      ],
    });
    render(<StatefulChat />);
    await ask();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "2 datasets found for your question weren't proposed because you can't search them.",
    );
  });

  it("has no proposal notice when every found dataset may be searched", async () => {
    render(<StatefulChat />);
    await ask();

    await screen.findByText("Proposed: Basel weather");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("replies that nothing matched when none of them may be searched", async () => {
    api.searchCrossDataset.mockResolvedValue({
      result: [
        {
          dataset: {
            id: "ds-browse",
            name: "Browse only",
            permissions: ["browsedataset"],
          },
        },
      ],
    });
    renderChat();
    await ask();

    expect(await screen.findByText(NO_DATASETS_MATCHED)).toBeVisible();
    expect(screen.queryByText(/^Input error/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Use these datasets" }),
    ).toBeNull();
  });
});

describe("Chat – a question without datasets in an open conversation", () => {
  const history = [
    {
      kind: 0,
      data: { payload: { query: "average rainfall in Basel" } },
      createdAt: "2026-11-20T10:00:00Z",
    },
    {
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

  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.queryDatasets = vi.fn().mockReturnValue(new Promise(() => {}));
    api.persistConversation.mockResolvedValue({ id: "conv-new" });
    api.searchCrossDataset.mockResolvedValue(crossDatasetResult);
  });

  const askAfterDeselectAll = async (
    text: string,
    props: Partial<React.ComponentProps<typeof Chat>> = {},
  ) => {
    render(
      <StatefulChat
        selectedDatasets={["ds-1", "ds-2"]}
        conversationId="conv-1"
        initialMessages={history}
        {...props}
      />,
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole("button", { name: "Deselect All" }),
      );
    });
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: text },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
  };

  it("discovers in the same conversation instead of creating a new one", async () => {
    await askAfterDeselectAll("rainfall in Zurich");

    await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalledOnce());
    expect(api.persistConversation).not.toHaveBeenCalled();
    expect(api.searchCrossDataset.mock.calls[0][0]).toMatchObject({
      query: "rainfall in Zurich",
      conversationOptions: {
        conversationId: "conv-1",
        autoCreateConversation: false,
      },
    });
    expect(push).not.toHaveBeenCalled();
  });

  it("saves the emptied selection before discovering", async () => {
    const saveSelection = vi.fn().mockResolvedValue(true);
    await askAfterDeselectAll("rainfall in Zurich", { saveSelection });

    await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalledOnce());
    expect(saveSelection).toHaveBeenCalledExactlyOnceWith("conv-1", []);
    expect(saveSelection.mock.invocationCallOrder[0]).toBeLessThan(
      api.searchCrossDataset.mock.invocationCallOrder[0],
    );
  });

  it("discovers only once the emptied selection is saved", async () => {
    let saved: (ok: boolean) => void = () => {};
    const saveSelection = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          saved = resolve;
        }),
    );
    await askAfterDeselectAll("rainfall in Zurich", { saveSelection });

    expect(saveSelection).toHaveBeenCalledOnce();
    expect(api.searchCrossDataset).not.toHaveBeenCalled();

    await act(async () => saved(true));
    await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalledOnce());
  });

  it("still discovers when saving the emptied selection fails", async () => {
    const saveSelection = vi.fn().mockRejectedValue(new Error("offline"));
    await askAfterDeselectAll("rainfall in Zurich", { saveSelection });

    await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalledOnce());
  });

  it("keeps the question in the thread when nothing is found", async () => {
    api.searchCrossDataset.mockResolvedValue({ result: [] });
    await askAfterDeselectAll("rainfall on Mars");

    expect(await screen.findByText("rainfall on Mars")).toBeInTheDocument();
    expect(screen.getByText(NO_DATASETS_MATCHED)).toBeInTheDocument();
    expect(screen.getAllByText("average rainfall in Basel")).not.toHaveLength(
      0,
    );
    expect(screen.queryByText(/^Input error/)).toBeNull();
  });

  it("adds the question and its proposal below the earlier messages", async () => {
    await askAfterDeselectAll("rainfall in Zurich");

    const asked = await screen.findByText("rainfall in Zurich");
    const earlier = screen.getAllByText("average rainfall in Basel")[0];
    expect(
      earlier.compareDocumentPosition(asked) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.getByText(
        "This dataset looks relevant to your question. Use it to answer?",
      ),
    ).toBeInTheDocument();
  });
});

describe("Chat – working status", () => {
  const pending = () => {
    let resolve!: (value: unknown) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  const send = async (text = "average rainfall in Basel") => {
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: text },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
  };

  const inDataAnswer = {
    result: { question: "average rainfall in Basel", entries: [] },
  };

  // A first question and the datasets offered for it, as stored by Gateway.
  const proposalHistory = [
    {
      kind: 0,
      data: { payload: { query: "average rainfall in Basel" } },
      createdAt: "2026-11-20T10:00:00Z",
    },
    {
      kind: 1,
      data: { payload: [{ dataset: { id: "ds-1", name: "Basel weather" } }] },
      createdAt: "2026-11-20T10:00:01Z",
    },
  ] as unknown as React.ComponentProps<typeof Chat>["initialMessages"];

  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.persistConversation.mockResolvedValue({ id: "conv-1" });
    api.persistConversationDeep = vi.fn().mockResolvedValue({ id: "conv-2" });
  });

  it("looks for datasets when none are selected, until the answer arrives", async () => {
    const search = pending();
    api.searchCrossDataset.mockReturnValue(search.promise);
    renderChat();
    await send();

    expect(await screen.findByText("Working: discovery")).toBeInTheDocument();
    await act(async () => search.resolve(crossDatasetResult));
    expect(screen.queryByText(/^Working:/)).not.toBeInTheDocument();
  });

  it("keeps the input locked without its own sending spinner while the status shows", async () => {
    const search = pending();
    api.searchCrossDataset.mockReturnValue(search.promise);
    renderChat();
    await send();

    expect(await screen.findByText("Working: discovery")).toBeInTheDocument();
    expect(screen.getByText("Input locked")).toBeInTheDocument();
    expect(screen.queryByText("Sending...")).not.toBeInTheDocument();
    await act(async () => search.resolve(crossDatasetResult));
    expect(screen.queryByText("Input locked")).not.toBeInTheDocument();
  });

  it("removes the working status when the request fails", async () => {
    const search = pending();
    api.searchCrossDataset.mockReturnValue(search.promise);
    renderChat();
    await send();

    expect(await screen.findByText("Working: discovery")).toBeInTheDocument();
    await act(async () => search.reject(new Error("unavailable")));
    expect(screen.queryByText(/^Working:/)).not.toBeInTheDocument();
  });

  it("shows the classified message and its reference under the question", async () => {
    api.searchCrossDataset.mockRejectedValue(
      gatewayErrorFromResponse(424, upstreamFailureBody(503)),
    );
    renderChat();
    await send();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      `The service is temporarily unavailable. reference ${CORRELATION_ID}`,
    );
    expect(screen.queryByText(/^Input error/)).toBeNull();
  });

  it("shows fixed copy, not the text of an error the UI did not write", async () => {
    api.searchCrossDataset.mockRejectedValue(
      new SyntaxError("Unexpected token '<', \"<html>\" is not valid JSON"),
    );
    renderChat();
    await send();

    expect(
      await screen.findByText("An unexpected error occurred"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Unexpected token/)).not.toBeInTheDocument();
  });

  it("answers from the selected datasets in a new chat", async () => {
    const answer = pending();
    api.searchInDataExplore.mockReturnValue(answer.promise);
    renderChat({ selectedDatasets: ["ds-1"] });
    await send();

    expect(await screen.findByText("Working: in-dataset")).toBeInTheDocument();
    // The answer is shown on the conversation page this navigates to.
    await act(async () => answer.resolve(inDataAnswer));
    expect(push).toHaveBeenCalledWith("/chat/conv-2");
  });

  it("answers from the selected datasets in a follow-up", async () => {
    const answer = pending();
    api.searchInDataExplore.mockReturnValue(answer.promise);
    renderChat({
      selectedDatasets: ["ds-1"],
      conversationId: "conv-1",
      initialMessages: [],
    });
    await send();

    expect(await screen.findByText("Working: in-dataset")).toBeInTheDocument();
    await act(async () => answer.resolve(inDataAnswer));
    expect(screen.queryByText(/^Working:/)).not.toBeInTheDocument();
  });

  it("answers from the offered datasets once the user confirms them", async () => {
    const answer = pending();
    api.searchInDataExplore.mockReturnValue(answer.promise);
    renderChat({
      selectedDatasets: ["ds-1"],
      conversationId: "conv-1",
      initialMessages: proposalHistory,
    });
    const confirm = await screen.findByRole("button", {
      name: "Use these datasets",
    });
    await act(async () => {
      fireEvent.click(confirm);
    });

    expect(await screen.findByText("Working: in-dataset")).toBeInTheDocument();
    await act(async () => answer.resolve(inDataAnswer));
    expect(screen.queryByText(/^Working:/)).not.toBeInTheDocument();
  });

  it("shows an error and keeps the proposal usable when its answer is missing", async () => {
    api.searchInDataExplore.mockResolvedValue({});
    renderChat({
      conversationId: "conv-1",
      selectedDatasets: ["ds-1"],
      initialMessages: proposalHistory,
    });
    const confirm = await screen.findByRole("button", {
      name: "Use these datasets",
    });
    await act(async () => {
      fireEvent.click(confirm);
    });

    expect(screen.getByText(/^Input error/)).toBeInTheDocument();
    expect(confirm).toBeEnabled();
  });

  it("keeps the asked selection when the first answer names fewer datasets", async () => {
    collectionsState.apiCollections = [{ id: "col-9", name: "Empty" }];
    api.persistConversationDeep = vi.fn().mockResolvedValue({ id: "conv-1" });
    api.searchInDataExplore.mockResolvedValue({
      result: {
        entries: [
          {
            status: 0,
            result: {
              kind: 2,
              markdown: "842 mm",
              sources: [{ datasetId: "ds-1" }],
            },
          },
        ],
      },
    });
    const onSelectedDatasetsChange = vi.fn();
    renderChat({
      selectedDatasets: ["ds-1", "ds-2"],
      onSelectedDatasetsChange,
    });
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "average rainfall in Basel" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    collectionsState.apiCollections = [];

    expect(push).toHaveBeenCalledExactlyOnceWith("/chat/conv-1");
    expect(onSelectedDatasetsChange).not.toHaveBeenCalled();
  });

  it("removes the working status when a follow-up fails", async () => {
    const answer = pending();
    api.searchInDataExplore.mockReturnValue(answer.promise);
    renderChat({
      selectedDatasets: ["ds-1"],
      conversationId: "conv-1",
      initialMessages: [],
    });
    await send();

    expect(await screen.findByText("Working: in-dataset")).toBeInTheDocument();
    await act(async () => answer.reject(new Error("unavailable")));
    expect(screen.queryByText(/^Working:/)).not.toBeInTheDocument();
  });

  it("removes the working status and shows an error when a follow-up answer cannot be read", async () => {
    const answer = pending();
    api.searchInDataExplore.mockReturnValue(answer.promise);
    renderChat({
      selectedDatasets: ["ds-1"],
      conversationId: "conv-1",
      initialMessages: [],
    });
    await send();

    expect(await screen.findByText("Working: in-dataset")).toBeInTheDocument();
    await act(async () => answer.resolve({}));
    expect(screen.queryByText(/^Working:/)).not.toBeInTheDocument();
    expect(screen.getByText("Failed to search in data")).toBeInTheDocument();
  });

  it("removes the working status when answering from confirmed datasets fails", async () => {
    const answer = pending();
    api.searchInDataExplore.mockReturnValue(answer.promise);
    renderChat({
      selectedDatasets: ["ds-1"],
      conversationId: "conv-1",
      initialMessages: proposalHistory,
    });
    const confirm = await screen.findByRole("button", {
      name: "Use these datasets",
    });
    await act(async () => {
      fireEvent.click(confirm);
    });

    expect(await screen.findByText("Working: in-dataset")).toBeInTheDocument();
    await act(async () => answer.reject(new Error("unavailable")));
    expect(screen.queryByText(/^Working:/)).not.toBeInTheDocument();
  });
});

describe("Chat – the question appears when it is sent", () => {
  const QUESTION = "average rainfall in Basel";
  const held = () => new Promise<never>(() => {});

  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.persistConversation.mockResolvedValue({ id: "conv-1" });
    api.persistConversationDeep = vi.fn().mockResolvedValue({ id: "conv-1" });
    api.searchCrossDataset.mockImplementation(held);
    api.searchInDataExplore.mockImplementation(held);
  });

  afterEach(() => {
    api.searchCrossDataset.mockReset();
    api.searchInDataExplore.mockReset();
  });

  it.each<[string, Partial<React.ComponentProps<typeof Chat>>]>([
    ["a new chat without datasets", {}],
    ["a new chat with datasets", { selectedDatasets: ["ds-1"] }],
    [
      "a new chat entered from a conversation",
      { conversationId: null, initialMessages: [] },
    ],
    [
      "an open chat without datasets",
      { conversationId: "conv-1", initialMessages: [] },
    ],
    [
      "an open chat with datasets",
      {
        conversationId: "conv-1",
        initialMessages: [],
        selectedDatasets: ["ds-1"],
      },
    ],
    ["an open chat whose history is loading", { conversationId: "conv-1" }],
  ])("in %s", async (_name, props) => {
    renderChat(props);
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: QUESTION },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });

    expect(screen.getByText(QUESTION, { selector: "li" })).toBeVisible();
    expect(screen.getByText(/^Working:/)).toBeInTheDocument();
    expect(screen.getByLabelText("Message")).toHaveValue("");
  });
});

describe("Chat – a failed question", () => {
  const QUESTION = "average rainfall in Basel";
  const answer = { result: { entries: [] } };
  const proposalHistory = [
    {
      id: "m-1",
      kind: 0,
      data: { payload: { query: "wind in Bern" } },
      createdAt: "2026-11-20T10:00:00Z",
    },
    {
      id: "m-2",
      kind: 1,
      data: { payload: [{ dataset: { id: "ds-1", name: "Basel weather" } }] },
      createdAt: "2026-11-20T10:00:01Z",
    },
  ] as unknown as React.ComponentProps<typeof Chat>["initialMessages"];

  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.queryDatasets = vi.fn().mockResolvedValue({ items: [] });
    api.persistConversation.mockResolvedValue({ id: "conv-1" });
    api.persistConversationDeep = vi.fn().mockResolvedValue({ id: "conv-1" });
    api.searchCrossDataset.mockResolvedValue(crossDatasetResult);
    api.searchInDataExplore.mockResolvedValue(answer);
  });

  afterEach(() => {
    api.hasToken = true;
    api.searchCrossDataset.mockReset();
    api.searchInDataExplore.mockReset();
  });

  const failNext = () => {
    api.searchCrossDataset.mockRejectedValueOnce(new Error("502"));
    api.searchInDataExplore.mockRejectedValueOnce(new Error("502"));
  };
  const send = async (text = QUESTION) => {
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: text },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
  };
  const questions = (text = QUESTION) =>
    screen.queryAllByText(text, { selector: "li" });

  it.each<[string, Partial<React.ComponentProps<typeof Chat>>]>([
    ["a new chat without datasets", {}],
    ["a new chat with datasets", { selectedDatasets: ["ds-1"] }],
    [
      "an open chat without datasets",
      { conversationId: "conv-1", initialMessages: proposalHistory },
    ],
    [
      "an open chat with datasets",
      {
        conversationId: "conv-1",
        initialMessages: proposalHistory,
        selectedDatasets: ["ds-1"],
      },
    ],
  ])("stays in %s with its error under it", async (_name, props) => {
    failNext();
    renderChat(props);
    await send();

    expect(questions()).toHaveLength(1);
    expect(questions()[0]).toContainElement(screen.getByRole("alert"));
    expect(screen.getByLabelText("Message")).toHaveValue("");
    expect(screen.queryByText(/^Input error/)).toBeNull();
    expect(push).not.toHaveBeenCalled();
    if (!props.initialMessages) return;
    expect(
      questions("wind in Bern")[0].compareDocumentPosition(questions()[0]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("stays with its error without a session", async () => {
    api.hasToken = false;
    renderChat();
    await send();

    expect(questions()[0]).toHaveTextContent(
      "No authentication token found. Please log in again.",
    );
  });

  it("is replaced by the same question asked again, in the same conversation", async () => {
    failNext();
    renderChat();
    await send();
    await send();

    expect(questions()).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(api.persistConversation).toHaveBeenCalledTimes(1);
    expect(
      api.searchCrossDataset.mock.calls[1][0].conversationOptions,
    ).toMatchObject({ conversationId: "conv-1" });
    expect(push).toHaveBeenCalledExactlyOnceWith("/chat/conv-1");
  });

  it("moves its error when another question fails too", async () => {
    failNext();
    renderChat();
    await send();
    failNext();
    await send("snow in Bern");

    expect(questions()).toHaveLength(0);
    expect(questions("snow in Bern")[0]).toContainElement(
      screen.getByRole("alert"),
    );
  });

  it("asks the next question with the changed selection, saved to its conversation first", async () => {
    const saveSelection = vi.fn().mockResolvedValue(true);
    failNext();
    render(
      <StatefulChat
        selectedDatasets={["ds-1"]}
        saveSelection={saveSelection}
      />,
    );
    await send();
    expect(saveSelection).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add datasets" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirm picks" }));
    });
    await send();

    expect(api.persistConversationDeep).toHaveBeenCalledTimes(1);
    expect(saveSelection).toHaveBeenCalledExactlyOnceWith("conv-1", [
      "ds-1",
      "ds-m",
      "ds-n",
    ]);
    expect(saveSelection.mock.invocationCallOrder[0]).toBeLessThan(
      api.searchInDataExplore.mock.invocationCallOrder[1],
    );
    expect(api.searchInDataExplore.mock.calls[1][0].datasetIds).toEqual([
      "ds-1",
      "ds-m",
      "ds-n",
    ]);
  });

  it("lets the next question create the conversation when creating it failed", async () => {
    api.persistConversation.mockRejectedValueOnce(new Error("502"));
    renderChat();
    await send();
    expect(questions()[0]).toContainElement(screen.getByRole("alert"));
    await send();

    expect(api.persistConversation).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledExactlyOnceWith("/chat/conv-1");
  });

  it("is gone in a new chat, whose question creates its own conversation", async () => {
    failNext();
    renderChat();
    await send();
    act(() => {
      requestNewChat();
    });
    expect(questions()).toHaveLength(0);
    expect(screen.queryByRole("alert")).toBeNull();
    await send("snow in Bern");

    expect(api.persistConversation).toHaveBeenCalledTimes(2);
  });

  const holdSearch = () => {
    let answer: () => void = () => {};
    let fail: () => void = () => {};
    api.searchCrossDataset.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          answer = () => resolve(crossDatasetResult);
          fail = () => reject(new Error("502"));
        }),
    );
    return {
      answer: () => act(async () => answer()),
      fail: () => act(async () => fail()),
    };
  };

  it("does not bring the user back when the answer arrives after they left", async () => {
    firstTurns.clear();
    const search = holdSearch();
    const { unmount } = renderChat();
    await send();
    unmount();
    await search.answer();

    expect(push).not.toHaveBeenCalled();
    expect(firstTurns.peek("conv-1")).toBeUndefined();
  });

  it.each(["answer", "fail"] as const)(
    "stays out of the new chat started while it runs (%s)",
    async (outcome) => {
      const search = holdSearch();
      const onSelectedDatasetsChange = vi.fn();
      renderChat({ onSelectedDatasetsChange });
      await send();
      act(() => requestNewChat());
      expect(questions()).toHaveLength(0);
      expect(screen.queryByText(/^Working:/)).toBeNull();
      await search[outcome]();

      expect(questions()).toHaveLength(0);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(push).not.toHaveBeenCalled();
      expect(onSelectedDatasetsChange).not.toHaveBeenCalled();
    },
  );

  it("leaves the next question of the new chat running, in its own conversation", async () => {
    api.persistConversation
      .mockResolvedValueOnce({ id: "conv-1" })
      .mockResolvedValueOnce({ id: "conv-2" });
    const abandoned = holdSearch();
    renderChat();
    await send();
    act(() => requestNewChat());
    const next = holdSearch();
    await send("snow in Bern");
    await abandoned.fail();

    expect(questions("snow in Bern")).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Working: discovery")).toBeInTheDocument();

    await next.answer();
    expect(push).toHaveBeenCalledExactlyOnceWith("/chat/conv-2");
  });

  it("forgets a conversation that is created after the new chat started", async () => {
    let created: () => void = () => {};
    api.persistConversation
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            created = () => resolve({ id: "conv-1" });
          }),
      )
      .mockResolvedValueOnce({ id: "conv-2" });
    renderChat();
    await send();
    act(() => requestNewChat());
    await act(async () => created());
    await send("snow in Bern");

    expect(
      api.searchCrossDataset.mock.calls[0][0].conversationOptions,
    ).toMatchObject({ conversationId: "conv-1" });
    expect(push).toHaveBeenCalledExactlyOnceWith("/chat/conv-2");
  });

  it("keeps the error of a confirmed proposal in the question box", async () => {
    failNext();
    renderChat({
      conversationId: "conv-1",
      initialMessages: proposalHistory,
      selectedDatasets: ["ds-1"],
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Use these datasets" }),
      );
    });

    expect(screen.getByText(/^Input error/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Chat – a search that finds nothing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    flags.on = new Set(["questionRecommendation"]);
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.getRecommendNextQueries = vi.fn().mockResolvedValue({ result: [] });
    api.persistConversation.mockResolvedValue({ id: "conv-1" });
    api.searchCrossDataset.mockResolvedValue({ result: [] });
  });

  afterEach(() => {
    flags.on = new Set();
    api.searchCrossDataset.mockReset();
  });

  it("is answered in a new chat, whose conversation then opens", async () => {
    renderChat();
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "rainfall on Mars" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });

    expect(screen.getByText("rainfall on Mars")).toBeInTheDocument();
    expect(screen.getByText(NO_DATASETS_MATCHED)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sources" })).toBeNull();
    expect(push).toHaveBeenCalledExactlyOnceWith("/chat/conv-1");
  });

  it("asks for no suggestions in an open chat", async () => {
    renderChat({ conversationId: "conv-1", initialMessages: [] });
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "rainfall on Mars" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });

    expect(screen.getByText(NO_DATASETS_MATCHED)).toBeInTheDocument();
    expect(api.getRecommendNextQueries).not.toHaveBeenCalled();
  });
});

describe("Chat – follow-up suggestions", () => {
  const storedConversation = [
    {
      id: "m-1",
      kind: 0,
      data: { payload: { query: "average rainfall in Basel" } },
      createdAt: "2026-11-20T10:00:00Z",
    },
    {
      id: "m-2",
      kind: 1,
      data: { payload: [{ dataset: { id: "ds-1", name: "Basel weather" } }] },
      createdAt: "2026-11-20T10:00:01Z",
    },
  ] as unknown as React.ComponentProps<typeof Chat>["initialMessages"];

  const inDataAnswer = {
    result: {
      question: "and in Zurich?",
      status: 0,
      entries: [{ result: { table: { columns: [], rows: [] } } }],
    },
  };

  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

  beforeEach(() => {
    vi.clearAllMocks();
    flags.on = new Set(["questionRecommendation"]);
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.persistConversation.mockResolvedValue({ id: "conv-1" });
    api.searchCrossDataset.mockResolvedValue(crossDatasetResult);
    api.getRecommendNextQueries = vi
      .fn()
      .mockResolvedValue({ result: [{ query: "Rainfall in Zurich" }] });
  });

  afterEach(() => {
    flags.on = new Set();
    api.hasToken = true;
  });

  const suggestionCalls = () =>
    (api.getRecommendNextQueries as ReturnType<typeof vi.fn>).mock.calls;

  const expectNoSuggestions = () => {
    expect(screen.queryByText(/^Suggestion:/)).not.toBeInTheDocument();
    expect(screen.queryByText("Suggestions loading")).not.toBeInTheDocument();
  };

  const openStored = (conversationId: string) =>
    renderChat({ conversationId, initialMessages: storedConversation });

  it("asks for no suggestions when a stored conversation is opened", async () => {
    openStored("conv-9");
    await screen.findByText("Proposed: Basel weather");
    await settle();

    expect(suggestionCalls()).toHaveLength(0);
    expectNoSuggestions();
  });

  const typeAndSend = async (text: string) => {
    fireEvent.change(await screen.findByLabelText("Message"), {
      target: { value: text },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
  };

  const startNewChat = async () => {
    renderChat();
    await typeAndSend("average rainfall in Basel");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/chat/conv-1"));
    await settle();
    cleanup();
  };

  const ask = async () => {
    await startNewChat();
    openStored("conv-1");
    await screen.findByText("Suggestions settled", undefined, {
      timeout: 3000,
    });
  };

  it("asks once, on the opened conversation, for the first answer of a new chat", async () => {
    await ask();

    expect(suggestionCalls()).toEqual([
      ["average rainfall in Basel", { signal: expect.any(AbortSignal) }],
    ]);
  });

  it("asks once, for the first answer of a new chat with datasets", async () => {
    api.persistConversationDeep = vi.fn().mockResolvedValue({ id: "conv-1" });
    api.searchInDataExplore.mockResolvedValue(inDataAnswer);
    renderChat({ selectedDatasets: ["ds-1"] });
    await typeAndSend("average rainfall in Basel");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/chat/conv-1"));
    cleanup();
    openStored("conv-1");
    await screen.findByText("Suggestion: Rainfall in Zurich");
    await settle();

    expect(suggestionCalls()).toHaveLength(1);
  });

  it("asks for the second answer of a new chat with its own question", async () => {
    await ask();
    await typeAndSend("snowfall in Bern");
    await waitFor(() => expect(suggestionCalls()).toHaveLength(2));
    await settle();

    expect(suggestionCalls().map(([question]) => question)).toEqual([
      "average rainfall in Basel",
      "snowfall in Bern",
    ]);
  });

  it("keeps the newer answer's suggestions when the history loads late", async () => {
    await startNewChat();
    const releaseSuggestions = holdSuggestions();
    const view = renderChat({
      conversationId: "conv-1",
      initialMessages: undefined,
    });
    await typeAndSend("snowfall in Bern");
    await waitFor(() => expect(suggestionCalls()).toHaveLength(1));

    view.rerender(
      <Chat
        selectedDatasets={[]}
        onSelectedDatasetsChange={vi.fn()}
        conversationId="conv-1"
        initialMessages={storedConversation}
      />,
    );
    await screen.findAllByText("average rainfall in Basel");
    await releaseSuggestions();
    await settle();

    expect(suggestionCalls().map(([question]) => question)).toEqual([
      "snowfall in Bern",
    ]);
    expect(
      screen.getByText("Suggestion: Rainfall in Zurich"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Suggestions loading")).not.toBeInTheDocument();
  });

  it("asks for nothing when another conversation opens before a new chat's history", async () => {
    await startNewChat();
    const view = renderChat({
      conversationId: "conv-1",
      initialMessages: undefined,
    });
    view.rerender(
      <Chat
        key="conv-8"
        selectedDatasets={[]}
        onSelectedDatasetsChange={vi.fn()}
        conversationId="conv-8"
        initialMessages={storedConversation}
      />,
    );
    await screen.findByText("Proposed: Basel weather");
    await settle();

    expect(suggestionCalls()).toHaveLength(0);
  });

  it("asks for nothing more when a chat started in this session is reopened", async () => {
    await ask();
    cleanup();
    openStored("conv-1");
    await settle();

    expect(suggestionCalls()).toHaveLength(1);
    expectNoSuggestions();
  });

  it("asks for nothing when a new chat was left before its history loaded", async () => {
    await startNewChat();
    renderChat({ conversationId: "conv-1", initialMessages: undefined });
    cleanup();
    openStored("conv-1");
    await settle();

    expect(suggestionCalls()).toHaveLength(0);
    expectNoSuggestions();
  });

  it("asks for nothing when suggestions are switched on after the first answer", async () => {
    flags.on = new Set();
    await startNewChat();
    openStored("conv-1");
    await settle();
    cleanup();
    flags.on = new Set(["questionRecommendation"]);
    openStored("conv-1");
    await settle();

    expect(suggestionCalls()).toHaveLength(0);
    expectNoSuggestions();
  });

  const sendFollowUp = async (search = async () => inDataAnswer) => {
    api.searchInDataExplore.mockImplementation(search);
    const view = renderChat({
      conversationId: "conv-9",
      initialMessages: storedConversation,
      selectedDatasets: ["ds-1"],
    });
    await screen.findByText("Proposed: Basel weather");
    await typeAndSend("and in Zurich?");
    await waitFor(() => expect(screen.queryByText(/^Working:/)).toBeNull());
    return view;
  };

  it("asks only for the new answer after a follow-up in a stored conversation", async () => {
    await sendFollowUp();
    await screen.findByText("Suggestion: Rainfall in Zurich");
    await settle();

    expect(suggestionCalls()).toEqual([
      ["and in Zurich?", { signal: expect.any(AbortSignal) }],
    ]);
  });

  it("asks once for the new proposal after a follow-up without datasets", async () => {
    openStored("conv-9");
    await screen.findByText("Proposed: Basel weather");
    await typeAndSend("snowfall in Bern");
    await screen.findByText("Suggestion: Rainfall in Zurich");
    await settle();

    expect(suggestionCalls()).toEqual([
      ["snowfall in Bern", { signal: expect.any(AbortSignal) }],
    ]);
  });

  it("asks once, with the original question, after a proposal is confirmed", async () => {
    api.searchInDataExplore.mockResolvedValue(inDataAnswer);
    renderChat({
      conversationId: "conv-9",
      initialMessages: storedConversation,
      selectedDatasets: ["ds-1"],
    });
    await act(async () => {
      fireEvent.click(
        await screen.findByRole("button", { name: "Use these datasets" }),
      );
    });
    await screen.findByText("Suggestion: Rainfall in Zurich");
    await settle();

    expect(suggestionCalls()).toEqual([
      ["average rainfall in Basel", { signal: expect.any(AbortSignal) }],
    ]);
  });

  it("shows at most three suggestions", async () => {
    api.getRecommendNextQueries = vi.fn().mockResolvedValue({
      result: ["one", "two", "three", "four"].map((query) => ({ query })),
    });

    await sendFollowUp();
    await screen.findByText("Suggestion: three");

    expect(screen.getAllByText(/^Suggestion:/)).toHaveLength(3);
  });

  const holdSuggestions = () => {
    let release!: (value: unknown) => void;
    api.getRecommendNextQueries = vi.fn(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    return () =>
      act(async () => release({ result: [{ query: "Rainfall in Zurich" }] }));
  };

  it("shows a placeholder until the suggestions arrive", async () => {
    const releaseSuggestions = holdSuggestions();
    await sendFollowUp();

    expect(await screen.findByText("Suggestions loading")).toBeInTheDocument();
    await releaseSuggestions();

    expect(screen.queryByText("Suggestions loading")).not.toBeInTheDocument();
    expect(
      screen.getByText("Suggestion: Rainfall in Zurich"),
    ).toBeInTheDocument();
  });

  it("clears the older answer's placeholder when a newer answer arrives", async () => {
    holdSuggestions();
    await sendFollowUp();
    await screen.findByText("Suggestions loading");
    await typeAndSend("and in Geneva?");
    await waitFor(() => expect(suggestionCalls()).toHaveLength(2));

    expect(screen.getAllByText("Suggestions loading")).toHaveLength(1);
  });

  it("drops suggestions that arrive after another conversation is opened", async () => {
    const releaseSuggestions = holdSuggestions();
    const view = await sendFollowUp();
    await waitFor(() => expect(suggestionCalls()).toHaveLength(1));
    const { signal } = suggestionCalls()[0][1] as { signal: AbortSignal };

    view.rerender(
      <Chat
        key="conv-8"
        selectedDatasets={["ds-1"]}
        onSelectedDatasetsChange={vi.fn()}
        conversationId="conv-8"
        initialMessages={storedConversation?.map((message) => ({
          ...message,
          id: `other-${message.id}`,
        }))}
      />,
    );
    await releaseSuggestions();
    await settle();

    expect(signal.aborted).toBe(true);
    expect(suggestionCalls()).toHaveLength(1);
    expect(screen.queryByText(/^Suggestion:/)).not.toBeInTheDocument();
  });

  it("asks for nothing when another conversation opens over a stored one", async () => {
    const view = openStored("conv-9");
    await screen.findByText("Proposed: Basel weather");

    view.rerender(
      <Chat
        key="conv-8"
        selectedDatasets={[]}
        onSelectedDatasetsChange={vi.fn()}
        conversationId="conv-8"
        initialMessages={undefined}
      />,
    );
    await settle();

    expect(suggestionCalls()).toHaveLength(0);
  });

  it("cancels the request when the user leaves Chat", async () => {
    holdSuggestions();
    const view = await sendFollowUp();
    await waitFor(() => expect(suggestionCalls()).toHaveLength(1));
    const { signal } = suggestionCalls()[0][1] as { signal: AbortSignal };

    view.unmount();

    expect(signal.aborted).toBe(true);
  });

  it("asks for nothing when question suggestions are switched off", async () => {
    flags.on = new Set();

    await sendFollowUp();
    await settle();

    expect(suggestionCalls()).toHaveLength(0);
    expectNoSuggestions();
  });

  it("asks for nothing and shows no placeholder without a session token", async () => {
    const searchAfterSignOut = async () => {
      api.hasToken = false;
      return inDataAnswer;
    };
    await sendFollowUp(searchAfterSignOut);
    await settle();

    expect(suggestionCalls()).toHaveLength(0);
    expectNoSuggestions();
  });

  it("shows the suggestions the Gateway returns", async () => {
    api.getRecommendNextQueries = vi
      .fn()
      .mockResolvedValue({ result: [{ query: "Rainfall in Zurich" }] });

    await ask();

    expect(
      screen.getByText("Suggestion: Rainfall in Zurich"),
    ).toBeInTheDocument();
  });

  it("shows no made-up suggestions when the Gateway call fails", async () => {
    api.getRecommendNextQueries = vi
      .fn()
      .mockRejectedValue(new Error("System error"));

    await ask();

    expect(screen.queryByText(/^Suggestion:/)).not.toBeInTheDocument();
    expect(screen.queryByText("Suggestions loading")).not.toBeInTheDocument();
    expect(screen.getByText("Proposed: Basel weather")).toBeInTheDocument();
  });

  it("shows no made-up suggestions when the Gateway returns none", async () => {
    api.getRecommendNextQueries = vi.fn().mockResolvedValue({ result: [] });

    await ask();

    expect(screen.queryByText(/^Suggestion:/)).not.toBeInTheDocument();
    expect(screen.queryByText("Suggestions loading")).not.toBeInTheDocument();
  });
});

describe("Chat – selected dataset details", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.queryDatasets = vi.fn(async (payload: { ids?: string[] }) => ({
      items: (payload.ids ?? []).map((id) => ({ id, name: id })),
    }));
  });

  it("loads details for the selected datasets by id", async () => {
    renderChat({ selectedDatasets: ["ds-1", "ds-2"] });

    expect(await screen.findByText("Details: ds-2")).toBeInTheDocument();
    expect(screen.getByText("Details: ds-1")).toBeInTheDocument();
    const payloads = (
      api.queryDatasets as ReturnType<typeof vi.fn>
    ).mock.calls.map(([payload]) => payload);
    expect(payloads.every((p) => Array.isArray(p.ids))).toBe(true);
  });
});

describe("Chat – input placeholder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  it("offers to find datasets when none are selected", () => {
    renderChat();

    expect(screen.getByLabelText("Message")).toHaveAttribute(
      "placeholder",
      "Ask a question and I'll find datasets to answer it...",
    );
  });

  it("names the count when several datasets are selected", () => {
    renderChat({ selectedDatasets: ["ds-1", "ds-2", "ds-3"] });

    expect(screen.getByLabelText("Message")).toHaveAttribute(
      "placeholder",
      "Ask about your 3 selected datasets...",
    );
  });

  it("uses the singular wording for one selected dataset", () => {
    renderChat({ selectedDatasets: ["ds-1"] });

    expect(screen.getByLabelText("Message")).toHaveAttribute(
      "placeholder",
      "Ask about your selected dataset...",
    );
  });
});

describe("Chat – Home handoff", () => {
  const ORIGINAL = "What was the mean temperature in Athens in July 2024?";

  const handOff = () => {
    const id = handoffStore.create({
      originalQuery: ORIGINAL,
      retrievalQuery: "Athens temperature 2024",
      intent: "question",
      chosenBy: "classifier",
    });
    return { id, originalQuery: ORIGINAL };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.persistConversation.mockResolvedValue({ id: "conv-9" });
    api.searchCrossDataset.mockResolvedValue(crossDatasetResult);
  });

  it("submits the original question once, after dropping the handoff from the URL", async () => {
    renderChat({ initialHandoff: handOff() });

    await waitFor(() => expect(push).toHaveBeenCalledWith("/chat/conv-9"));
    expect(router.replace).toHaveBeenCalledWith("/chat");
    expect(router.replace.mock.invocationCallOrder[0]).toBeLessThan(
      api.persistConversation.mock.invocationCallOrder[0],
    );
    expect(api.persistConversation).toHaveBeenCalledTimes(1);
    expect(api.persistConversation.mock.calls[0][0]).toEqual({
      name: ORIGINAL,
    });
    expect(screen.getByText(ORIGINAL)).toBeInTheDocument();
  });

  it("discovers with the original question, which Gateway stores for analysis", async () => {
    renderChat({ initialHandoff: handOff() });
    await waitFor(() =>
      expect(api.searchCrossDataset).toHaveBeenCalledTimes(1),
    );
    expect(api.searchCrossDataset.mock.calls[0][0].query).toBe(ORIGINAL);
  });

  it("submits once even when mounted again for the same handoff", async () => {
    const handoff = handOff();
    const first = renderChat({ initialHandoff: handoff });
    await waitFor(() =>
      expect(api.persistConversation).toHaveBeenCalledTimes(1),
    );
    first.unmount();
    renderChat({ initialHandoff: handoff });
    await act(async () => {});
    expect(api.persistConversation).toHaveBeenCalledTimes(1);
  });

  it("keeps the question in the conversation, with its error, when the handoff submission fails", async () => {
    api.persistConversation.mockRejectedValueOnce(new Error("unavailable"));
    renderChat({ initialHandoff: handOff() });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "An unexpected error occurred",
    );
    expect(screen.getByText(ORIGINAL, { selector: "li" })).toContainElement(
      screen.getByRole("alert"),
    );
    expect(screen.getByLabelText("Message")).toHaveValue("");
    expect(api.persistConversation).toHaveBeenCalledTimes(1);
  });

  it("waits for authentication before submitting", async () => {
    api.hasToken = false;
    const handoff = handOff();
    const view = renderChat({ initialHandoff: handoff });
    await act(async () => {});
    expect(api.persistConversation).not.toHaveBeenCalled();

    api.hasToken = true;
    view.rerender(
      <Chat
        selectedDatasets={[]}
        onSelectedDatasetsChange={vi.fn()}
        conversationId={null}
        initialMessages={undefined}
        initialHandoff={handoff}
      />,
    );
    await waitFor(() =>
      expect(api.persistConversation).toHaveBeenCalledTimes(1),
    );
  });
});

describe("Chat – collection selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    collectionsState.apiCollections = [];
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  const pick = async () => {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Pick collection" }));
    });
  };

  it("asks the Gateway for the collection's datasets with collectionIds", async () => {
    const queryDatasets = vi.fn().mockResolvedValue({
      items: [
        { id: "ds-a", name: "A", permissions: ["searchdataset"] },
        { id: "ds-b", name: "B", permissions: ["searchdataset"] },
      ],
      count: 2,
    });
    api.queryDatasets = queryDatasets;
    const onSelectedDatasetsChange = vi.fn();
    renderChat({ onSelectedDatasetsChange });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Pick collection" }));
    });

    await waitFor(() => expect(queryDatasets).toHaveBeenCalledTimes(1));
    const payload = queryDatasets.mock.calls[0][0];
    expect(payload.collectionIds).toEqual(["col-7"]);
    expect(payload).not.toHaveProperty("collections");
    await waitFor(() =>
      expect(onSelectedDatasetsChange).toHaveBeenCalledWith(["ds-a", "ds-b"]),
    );
  });

  it.each([
    ["has no datasets to select", () => Promise.resolve({ items: [] })],
    ["can't be read", () => Promise.reject(new Error("offline"))],
  ])(
    "asks once for the address's collection when it %s",
    async (_case, answer) => {
      collectionsState.apiCollections = [{ id: "col-9", name: "Empty" }];
      const queryDatasets = vi.fn(answer);
      api.queryDatasets = queryDatasets;
      render(<StatefulChat initialCollectionId="col-9" />);

      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent(/collection/i),
      );
      for (let round = 0; round < 5; round += 1) {
        await act(async () => {});
      }

      expect(queryDatasets).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("Input locked")).toBeNull();
    },
  );

  it("says so when the collection has no datasets to select", async () => {
    api.queryDatasets = vi.fn().mockResolvedValue({ items: [], count: 0 });
    render(<StatefulChat selectedDatasets={["ds-old"]} />);

    await pick();

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "This collection has no datasets you can search right now.",
      ),
    );
    expect(screen.queryByText(/ds-old/)).toBeNull();
    expect(screen.queryByText("Input locked")).toBeNull();
  });

  describe("for a collection that lists its datasets", () => {
    beforeEach(() => {
      picker.collection = {
        id: "col-meteo",
        name: "Meteo",
        datasets: [
          { id: "ds-era", code: "era", name: "Era5land" },
          { id: "ds-rain", code: "rain", name: "Rainfall" },
        ],
      };
    });
    afterEach(() => {
      picker.collection = { id: "col-7", name: "Weather" };
    });

    it("selects only the datasets the user may search, named by the lookup, and says how many were left out", async () => {
      api.queryDatasets = vi.fn().mockResolvedValue({
        items: [
          { id: "ds-era", name: "Era5land" },
          {
            id: "ds-rain",
            name: "Rainfall (daily)",
            permissions: ["searchdataset"],
          },
        ],
      });
      render(<StatefulChat />);

      await pick();

      expect(
        (await screen.findAllByText(/ds-rain Named: Rainfall \(daily\)/))[0],
      ).toBeInTheDocument();
      expect(screen.queryByText(/ds-era/)).toBeNull();
      expect(screen.getAllByRole("status")[0]).toHaveTextContent(
        "1 dataset from this collection wasn't added because you can't search it or it's no longer available.",
      );
    });

    it("locks the question box until the collection's datasets are checked", async () => {
      let answer: (value: unknown) => void = () => {};
      api.queryDatasets = vi.fn().mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      render(<StatefulChat />);

      await pick();
      expect(screen.getByText("Input locked")).toBeInTheDocument();

      await act(async () =>
        answer({
          items: [
            { id: "ds-rain", name: "Rainfall", permissions: ["searchdataset"] },
          ],
        }),
      );
      expect(screen.queryByText("Input locked")).toBeNull();
    });

    it("selects nothing and explains it when none may be searched", async () => {
      api.queryDatasets = vi.fn().mockResolvedValue({
        items: [{ id: "ds-era", name: "Era5land" }],
      });
      render(<StatefulChat selectedDatasets={["ds-old"]} />);

      await pick();

      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent(
          "2 datasets from this collection weren't added because you can't search them or they're no longer available.",
        ),
      );
      expect(screen.queryByText(/ds-old/)).toBeNull();
    });

    it("selects nothing and says so when the lookup fails", async () => {
      api.queryDatasets = vi.fn().mockRejectedValue(new Error("502"));
      render(<StatefulChat selectedDatasets={["ds-old"]} />);

      await pick();

      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent(
          "We couldn't load this collection's datasets. Pick it again to retry.",
        ),
      );
      expect(screen.queryByText(/ds-old/)).toBeNull();
      expect(screen.queryByText("Input locked")).toBeNull();
    });
  });
});

describe("Chat – handed-over selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.queryDatasets = vi.fn().mockReturnValue(new Promise(() => {}));
  });

  it("names the handed-over datasets in the panel before their details load", () => {
    renderChat({
      selectedDatasets: ["ds-a"],
      selectedDatasetNames: { "ds-a": "Air quality" },
    });

    expect(
      screen.getByText("Missing: ds-a Named: Air quality"),
    ).toBeInTheDocument();
  });

  it("shows the hand-over notice in the panel", () => {
    renderChat({
      selectionNotice: "The selected datasets could not be loaded.",
    });

    expect(screen.getByRole("status")).toHaveTextContent(
      "The selected datasets could not be loaded.",
    );
  });

  it("shows no notice without one", () => {
    renderChat();

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  describe("on a screen where the panel starts closed", () => {
    const width = window.innerWidth;
    beforeEach(() => {
      window.innerWidth = 800;
    });
    afterEach(() => {
      window.innerWidth = width;
    });

    it("opens the panel to show the hand-over notice", () => {
      renderChat({ selectionNotice: "2 datasets were removed." });

      expect(screen.getByRole("status")).toHaveTextContent(
        "2 datasets were removed.",
      );
    });

    it("keeps the panel closed without a notice", () => {
      renderChat({ selectedDatasets: ["ds-a"] });

      expect(
        screen
          .getByRole("list", { name: "Selected datasets panel" })
          .closest("[inert]"),
      ).not.toBeNull();
    });
  });

  it("locks the input while the handed-over selection loads", () => {
    renderChat({ isSelectionLoading: true });

    expect(screen.getByText("Input locked")).toBeInTheDocument();
  });

  it.each([
    [["ds-a"], true],
    [[], false],
  ])(
    "with selection %j the empty view mentions datasets: %s",
    (selectedDatasets, shown) => {
      renderChat({ selectedDatasets });

      expect(screen.queryByText("Empty view with datasets") !== null).toBe(
        shown,
      );
    },
  );
});

describe("Chat – clearing the selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.queryDatasets = vi.fn().mockReturnValue(new Promise(() => {}));
  });
  afterEach(() => {
    address.params = new URLSearchParams();
  });

  const click = async (name: string) => {
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name })[0]);
    });
  };

  it("Deselect All empties the selection and passes the empty selection on", async () => {
    const followSelection = vi.fn();
    render(
      <StatefulChat
        selectedDatasets={["ds-a", "ds-b"]}
        followSelection={followSelection}
      />,
    );

    await click("Deselect All");

    expect(screen.queryByText(/ds-a/)).toBeNull();
    expect(followSelection).toHaveBeenCalledExactlyOnceWith([]);
  });

  it("Deselect All clears the picked collection", async () => {
    api.queryDatasets = vi.fn().mockResolvedValue({
      items: [{ id: "ds-a", name: "A", permissions: ["searchdataset"] }],
    });
    render(<StatefulChat />);
    await click("Pick collection");
    await screen.findAllByText("Collection: Weather");

    await click("Deselect All");

    expect(screen.queryByText("Collection: Weather")).toBeNull();
  });

  it("removing the last dataset of a picked collection clears the collection, but not before", async () => {
    api.queryDatasets = vi.fn().mockResolvedValue({
      items: [
        { id: "ds-a", name: "A", permissions: ["searchdataset"] },
        { id: "ds-b", name: "B", permissions: ["searchdataset"] },
      ],
    });
    render(<StatefulChat />);
    await click("Pick collection");
    await screen.findAllByText("Collection: Weather");

    await click("Remove ds-a");
    expect(screen.getAllByText("Collection: Weather")).not.toHaveLength(0);

    await click("Remove ds-b");
    expect(screen.queryByText("Collection: Weather")).toBeNull();
  });

  describe("each selection change made here is passed on", () => {
    it("passes on what remains after each removal", async () => {
      const followSelection = vi.fn();
      render(
        <StatefulChat
          selectedDatasets={["ds-a", "ds-b"]}
          followSelection={followSelection}
        />,
      );

      await click("Remove ds-a");
      await click("Remove ds-b");

      expect(followSelection.mock.calls).toEqual([[["ds-b"]], [[]]]);
    });

    it("passes on a picked collection's datasets", async () => {
      api.queryDatasets = vi.fn().mockResolvedValue({
        items: [{ id: "ds-b", name: "B", permissions: ["searchdataset"] }],
      });
      const followSelection = vi.fn();
      render(
        <StatefulChat
          selectedDatasets={["ds-a"]}
          followSelection={followSelection}
        />,
      );

      await click("Pick collection");

      await waitFor(() =>
        expect(followSelection).toHaveBeenLastCalledWith(["ds-b"]),
      );
    });

    it("passes on datasets added in the Add datasets dialog", async () => {
      const followSelection = vi.fn();
      render(
        <StatefulChat
          selectedDatasets={["ds-a"]}
          followSelection={followSelection}
        />,
      );

      await click("Add datasets");
      await click("Confirm picks");

      expect(followSelection).toHaveBeenCalledExactlyOnceWith([
        "ds-a",
        "ds-m",
        "ds-n",
      ]);
    });
  });

  describe("opening and closing the Selected Datasets panel", () => {
    const isUsable = (element: HTMLElement) =>
      element.closest("[inert]") === null;
    const openButton = () =>
      screen.queryByRole("button", { name: "1 selected in chat" });
    const panel = () =>
      screen.getByRole("list", { name: "Selected datasets panel" });
    const afterEveryAnimation = () =>
      act(() => new Promise((resolve) => setTimeout(resolve, 700)));

    it("offers either the panel or the button that opens it", async () => {
      render(<StatefulChat selectedDatasets={["ds-a"]} />);
      expect(isUsable(panel())).toBe(true);
      expect(openButton()).not.toBeInTheDocument();

      await click("Close panel");
      expect(isUsable(panel())).toBe(false);
      expect(openButton()).toBeInTheDocument();

      await click("1 selected in chat");
      expect(isUsable(panel())).toBe(true);
      expect(openButton()).not.toBeInTheDocument();
    });

    it("stays open when reopened while it is still closing", async () => {
      render(<StatefulChat selectedDatasets={["ds-a"]} />);

      await click("Close panel");
      await click("1 selected in chat");
      await afterEveryAnimation();

      expect(isUsable(panel())).toBe(true);
    });
  });

  describe("adding datasets", () => {
    it("adds the picks by name after the current selection and asks nothing", async () => {
      render(<StatefulChat selectedDatasets={["ds-a"]} />);

      await click("Add datasets");
      expect(screen.getByText("Already in chat: ds-a")).toBeInTheDocument();
      await click("Confirm picks");

      const panel = within(
        screen.getByRole("list", { name: "Selected datasets panel" }),
      );
      expect(
        panel.getAllByRole("listitem").map((item) => item.textContent),
      ).toEqual([
        expect.stringContaining("ds-a"),
        expect.stringContaining("ds-m Named: Snow"),
        expect.stringContaining("ds-n Named: Wind"),
      ]);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(api.persistConversation).not.toHaveBeenCalled();
      expect(api.searchInDataExplore).not.toHaveBeenCalled();
      expect(api.searchCrossDataset).not.toHaveBeenCalled();
    });

    it("selects exactly the picks when nothing was selected", async () => {
      const onSelectedDatasetsChange = vi.fn();
      renderChat({ selectedDatasets: [], onSelectedDatasetsChange });

      await click("Add datasets");
      await click("Confirm picks");

      expect(onSelectedDatasetsChange).toHaveBeenCalledExactlyOnceWith([
        "ds-m",
        "ds-n",
      ]);
    });

    it("never adds a dataset twice", async () => {
      const onSelectedDatasetsChange = vi.fn();
      renderChat({
        selectedDatasets: ["ds-n", "ds-a"],
        onSelectedDatasetsChange,
      });

      await click("Add datasets");
      await click("Confirm picks");

      expect(onSelectedDatasetsChange).toHaveBeenCalledExactlyOnceWith([
        "ds-n",
        "ds-a",
        "ds-m",
      ]);
    });

    it("leaves the selection alone on cancel", async () => {
      const onSelectedDatasetsChange = vi.fn();
      renderChat({ selectedDatasets: ["ds-a"], onSelectedDatasetsChange });

      await click("Add datasets");
      await click("Cancel picks");

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(onSelectedDatasetsChange).not.toHaveBeenCalled();
    });

    it("is not offered for a pinned selection (Weather or Math)", () => {
      render(
        <StatefulChat selectedDatasets={["ds-a"]} hideCollectionActions />,
      );

      expect(screen.queryByRole("button", { name: "Add datasets" })).toBeNull();
    });

    it("is not offered in the Sources view", async () => {
      api.persistConversation.mockResolvedValue({ id: "conv-1" });
      api.searchCrossDataset.mockResolvedValue(crossDatasetResult);
      render(<StatefulChat />);
      fireEvent.change(screen.getByLabelText("Message"), {
        target: { value: "rain" },
      });
      await click("Send");

      await click("Sources");

      expect(screen.queryByRole("button", { name: "Add datasets" })).toBeNull();
    });

    it("waits with the picks for a selection that starts loading behind the dialog", async () => {
      const { rerender } = render(<StatefulChat isSelectionLoading={false} />);
      await click("Add datasets");

      rerender(<StatefulChat isSelectionLoading />);
      expect(
        screen.getByRole("button", { name: "Confirm picks" }),
      ).toBeDisabled();

      rerender(<StatefulChat isSelectionLoading={false} />);
      expect(
        screen.getByRole("button", { name: "Confirm picks" }),
      ).toBeEnabled();
    });

    it("shows the added datasets when the panel was closed behind the dialog", async () => {
      const desktopWidth = window.innerWidth;
      render(<StatefulChat selectedDatasets={["ds-a"]} />);
      await click("Add datasets");
      try {
        window.innerWidth = 390;
        fireEvent(window, new Event("resize"));
        const panel = screen.getByRole("list", {
          name: "Selected datasets panel",
        });
        expect(panel.closest("[inert]")).not.toBeNull();

        await click("Confirm picks");

        expect(panel.closest("[inert]")).toBeNull();
        expect(within(panel).getAllByRole("listitem")).toHaveLength(3);
      } finally {
        window.innerWidth = desktopWidth;
      }
    });

    it("is disabled while the selection loads and works again after", () => {
      const { rerender } = render(<StatefulChat isSelectionLoading />);
      expect(
        screen.getByRole("button", { name: "Add datasets" }),
      ).toBeDisabled();

      rerender(<StatefulChat isSelectionLoading={false} />);

      expect(
        screen.getByRole("button", { name: "Add datasets" }),
      ).toBeEnabled();
    });
  });

  it("offers no Deselect All for a pinned selection (Weather or Math)", () => {
    render(<StatefulChat selectedDatasets={["ds-a"]} hideCollectionActions />);

    expect(screen.queryByRole("button", { name: "Deselect All" })).toBeNull();
  });

  it("offers no Deselect All in the Sources view", async () => {
    api.persistConversation.mockResolvedValue({ id: "conv-1" });
    api.searchCrossDataset.mockResolvedValue(crossDatasetResult);
    render(<StatefulChat />);
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "rain" },
    });
    await click("Send");
    expect(
      screen.getAllByRole("button", { name: "Deselect All" }),
    ).not.toHaveLength(0);

    await click("Sources");

    expect(screen.queryByRole("button", { name: "Deselect All" })).toBeNull();
  });

  it("offers no per-dataset remove in the Sources view", async () => {
    api.persistConversation.mockResolvedValue({ id: "conv-1" });
    api.searchCrossDataset.mockResolvedValue(crossDatasetResult);
    render(<StatefulChat />);
    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "rain" },
    });
    await click("Send");
    expect(
      screen.getAllByRole("button", { name: /^Remove / }),
    ).not.toHaveLength(0);

    await click("Sources");

    expect(screen.queryByRole("button", { name: /^Remove / })).toBeNull();
  });

  it("offers no per-dataset remove where the page hides it (Weather and Math chats)", () => {
    render(<StatefulChat selectedDatasets={["ds-a"]} hideCollectionActions />);

    expect(screen.queryByRole("button", { name: /^Remove / })).toBeNull();
  });
});

describe("Chat – proposal follows the selection", () => {
  const proposalHistory = [
    {
      kind: 0,
      data: { payload: { query: "average rainfall in Basel" } },
      createdAt: "2026-11-20T10:00:00Z",
    },
    {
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

  const width = window.innerWidth;
  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.queryDatasets = vi.fn().mockReturnValue(new Promise(() => {}));
    api.searchInDataExplore.mockReturnValue(new Promise(() => {}));
  });
  afterEach(() => {
    window.innerWidth = width;
  });

  const click = async (name: string) => {
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name }));
    });
  };

  it("a proposal chip deselects a selected dataset", async () => {
    render(
      <StatefulChat
        selectedDatasets={["ds-1", "ds-2"]}
        conversationId="conv-1"
        initialMessages={proposalHistory}
      />,
    );

    await click("Toggle Basel weather");

    expect(screen.getByText("Selected: ds-2")).toBeInTheDocument();
    expect(api.searchInDataExplore).not.toHaveBeenCalled();
  });

  it("a proposal chip selects a dataset with its name", async () => {
    render(
      <StatefulChat
        selectedDatasets={["ds-1"]}
        conversationId="conv-1"
        initialMessages={proposalHistory}
      />,
    );

    await click("Toggle Basel rain");

    expect(screen.getByText("Selected: ds-1, ds-2")).toBeInTheDocument();
    const panel = screen.getAllByRole("list", {
      name: "Selected datasets panel",
    })[0];
    expect(panel).toHaveTextContent("ds-2 Named: Basel rain");
  });

  it.each([
    ["deselects", ["ds-1"], "Toggle Basel weather", []],
    ["selects", ["ds-1"], "Toggle Basel rain", ["ds-1", "ds-2"]],
  ])("passes on what a proposal %s", async (_, selected, button, expected) => {
    const followSelection = vi.fn();
    render(
      <StatefulChat
        selectedDatasets={selected}
        conversationId="conv-1"
        initialMessages={proposalHistory}
        followSelection={followSelection}
      />,
    );

    await click(button);

    expect(followSelection).toHaveBeenCalledExactlyOnceWith(expected);
  });

  it("tells the proposal which datasets are selected", async () => {
    render(
      <StatefulChat
        selectedDatasets={["ds-9"]}
        conversationId="conv-1"
        initialMessages={proposalHistory}
      />,
    );

    expect(await screen.findByText("Selected: ds-9")).toBeInTheDocument();
  });

  it("answers from the current selection, not the proposal", async () => {
    render(
      <StatefulChat
        selectedDatasets={["ds-9"]}
        conversationId="conv-1"
        initialMessages={proposalHistory}
      />,
    );

    await click("Use these datasets");

    expect(api.searchInDataExplore).toHaveBeenCalledOnce();
    expect(api.searchInDataExplore.mock.calls[0][0].datasetIds).toEqual([
      "ds-9",
    ]);
  });

  it("keeps the clicked proposal disabled while it answers", async () => {
    render(
      <StatefulChat
        selectedDatasets={["ds-9"]}
        conversationId="conv-1"
        initialMessages={proposalHistory}
      />,
    );

    await click("Use these datasets");

    expect(
      screen.getByRole("button", { name: "Use these datasets" }),
    ).toBeDisabled();
  });

  it("keeps the proposal disabled once answered", async () => {
    api.searchInDataExplore.mockResolvedValue({
      result: {
        status: 0,
        entries: [{ result: { table: { columns: [], rows: [] } } }],
      },
    });
    render(
      <StatefulChat
        selectedDatasets={["ds-9"]}
        conversationId="conv-1"
        initialMessages={proposalHistory}
      />,
    );

    await click("Use these datasets");
    await waitFor(() => expect(screen.queryByText(/^Working:/)).toBeNull());

    expect(
      screen.getByRole("button", { name: "Use these datasets" }),
    ).toBeDisabled();
  });

  it("lets a proposal be used again when its answer fails", async () => {
    api.searchInDataExplore.mockRejectedValue(new Error("Gateway down"));
    render(
      <StatefulChat
        selectedDatasets={["ds-9"]}
        conversationId="conv-1"
        initialMessages={proposalHistory}
      />,
    );

    await click("Use these datasets");
    await waitFor(() => expect(screen.queryByText(/^Working:/)).toBeNull());

    expect(
      screen.getByRole("button", { name: "Use these datasets" }),
    ).toBeEnabled();
  });

  it("locks removing from the selection while the proposal answers, and unlocks after", async () => {
    let answer: (value: unknown) => void = () => {};
    api.searchInDataExplore.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(
      <StatefulChat
        selectedDatasets={["ds-9"]}
        conversationId="conv-1"
        initialMessages={proposalHistory}
      />,
    );
    expect(
      (await screen.findAllByRole("button", { name: "Remove ds-9" }))[0],
    ).toBeEnabled();

    await click("Use these datasets");

    expect(
      screen.getAllByRole("button", { name: "Remove ds-9" })[0],
    ).toBeDisabled();
    expect(
      screen.getAllByRole("button", { name: "Deselect All" })[0],
    ).toBeDisabled();
    expect(
      screen.getAllByRole("button", { name: "Add datasets" })[0],
    ).toBeDisabled();

    await act(async () => {
      answer({
        status: 0,
        entries: [{ result: { table: { columns: [], rows: [] } } }],
      });
    });

    expect(
      screen.getAllByRole("button", { name: "Remove ds-9" })[0],
    ).toBeEnabled();
    expect(
      screen.getAllByRole("button", { name: "Deselect All" })[0],
    ).toBeEnabled();
  });

  it("asks the next question about the datasets left and added after an answer, without a warning", async () => {
    api.searchInDataExplore.mockResolvedValue({
      status: 0,
      entries: [{ result: { table: { columns: [], rows: [] } } }],
    });
    render(
      <StatefulChat
        selectedDatasets={["ds-9", "ds-8"]}
        conversationId="conv-1"
        initialMessages={proposalHistory}
      />,
    );
    await click("Use these datasets");
    await waitFor(() => expect(screen.queryByText(/^Working:/)).toBeNull());

    await act(async () => {
      fireEvent.click(
        screen.getAllByRole("button", { name: "Remove ds-8" })[0],
      );
    });

    await click("Add datasets");
    await click("Confirm picks");

    expect(screen.queryByText(/datasets.*changed/i)).toBeNull();

    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "and in Bern?" },
    });
    await click("Send");

    expect(api.searchInDataExplore.mock.lastCall?.[0].datasetIds).toEqual([
      "ds-9",
      "ds-m",
      "ds-n",
    ]);
  });

  it("disables the proposal's button while another request is pending", async () => {
    render(
      <StatefulChat
        selectedDatasets={["ds-9"]}
        conversationId="conv-1"
        initialMessages={proposalHistory}
      />,
    );
    expect(
      await screen.findByRole("button", { name: "Use these datasets" }),
    ).toBeEnabled();

    fireEvent.change(screen.getAllByLabelText("Message")[0], {
      target: { value: "and in August?" },
    });
    await click("Send");

    expect(
      screen.getByRole("button", { name: "Use these datasets" }),
    ).toBeDisabled();
  });
});

describe("Chat – saves the selection before asking (D18)", () => {
  const history = [
    {
      kind: 0,
      data: { payload: { query: "average rainfall in Basel" } },
      createdAt: "2026-11-20T10:00:00Z",
    },
    {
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

  const answer = {
    result: {
      question: "and in Zurich?",
      status: 0,
      entries: [{ result: { table: { columns: [], rows: [] } } }],
    },
  };

  const send = async (text = "and in Zurich?") => {
    fireEvent.change(await screen.findByLabelText("Message"), {
      target: { value: text },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
  };

  const click = async (name: string) => {
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name }));
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    api.queryDatasets = vi.fn().mockReturnValue(new Promise(() => {}));
    api.persistConversationDeep = vi.fn().mockResolvedValue({ id: "conv-2" });
    api.searchInDataExplore.mockResolvedValue(answer);
  });

  afterEach(() => {
    api.hasToken = true;
  });

  const inConversation = (
    selectedDatasets: string[],
    saveSelection: React.ComponentProps<typeof Chat>["saveSelection"],
  ) =>
    render(
      <StatefulChat
        selectedDatasets={selectedDatasets}
        conversationId="conv-1"
        initialMessages={history}
        saveSelection={saveSelection}
      />,
    );

  const firstCall = (mock: { mock: { invocationCallOrder: number[] } }) =>
    mock.mock.invocationCallOrder[0];

  it("shows a typed question while its selection is still saving", async () => {
    let saved: (ok: boolean) => void = () => {};
    const saveSelection = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          saved = resolve;
        }),
    );
    inConversation(["ds-1", "ds-2"], saveSelection);

    await send("and in Geneva?");

    expect(screen.getByText("and in Geneva?")).toBeInTheDocument();
    expect(saveSelection).toHaveBeenCalledOnce();
    expect(api.searchInDataExplore).not.toHaveBeenCalled();

    await act(async () => saved(true));
    await waitFor(() => expect(api.searchInDataExplore).toHaveBeenCalledOnce());
  });

  it.each([
    ["with datasets", ["ds-1"]],
    ["without datasets", []],
  ])("saves nothing for a question %s without a session", async (_, ids) => {
    api.hasToken = false;
    const saveSelection = vi.fn().mockResolvedValue(true);
    inConversation(ids, saveSelection);

    await send();

    expect(saveSelection).not.toHaveBeenCalled();
  });

  it("saves nothing for an accepted proposal without a session", async () => {
    api.hasToken = false;
    const saveSelection = vi.fn().mockResolvedValue(true);
    inConversation(["ds-2"], saveSelection);

    await click("Use these datasets");

    expect(saveSelection).not.toHaveBeenCalled();
  });

  it("saves a typed question's selection before sending it", async () => {
    const saveSelection = vi.fn().mockResolvedValue(true);
    inConversation(["ds-1", "ds-2"], saveSelection);

    await send();

    await waitFor(() => expect(api.searchInDataExplore).toHaveBeenCalled());
    expect(saveSelection).toHaveBeenCalledExactlyOnceWith("conv-1", [
      "ds-1",
      "ds-2",
    ]);
    expect(firstCall(saveSelection)).toBeLessThan(
      firstCall(api.searchInDataExplore),
    );
  });

  it("saves an accepted proposal's selection before sending it", async () => {
    const saveSelection = vi.fn().mockResolvedValue(true);
    inConversation(["ds-2"], saveSelection);

    await click("Use these datasets");

    await waitFor(() => expect(api.searchInDataExplore).toHaveBeenCalled());
    expect(saveSelection).toHaveBeenCalledExactlyOnceWith("conv-1", ["ds-2"]);
    expect(firstCall(saveSelection)).toBeLessThan(
      firstCall(api.searchInDataExplore),
    );
  });

  it("waits for the save to finish before sending the question", async () => {
    let finishSave: (saved: boolean) => void = () => {};
    const saveSelection = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishSave = resolve;
        }),
    );
    inConversation(["ds-2"], saveSelection);

    await click("Use these datasets");
    expect(saveSelection).toHaveBeenCalledOnce();
    expect(api.searchInDataExplore).not.toHaveBeenCalled();

    await act(async () => finishSave(true));

    await waitFor(() => expect(api.searchInDataExplore).toHaveBeenCalledOnce());
  });

  it.each([
    ["a typed", () => send()],
    ["an accepted", () => click("Use these datasets")],
  ])("still sends %s question when the save fails", async (_name, ask) => {
    const saveSelection = vi.fn().mockRejectedValue(new Error("Gateway down"));
    inConversation(["ds-2"], saveSelection);

    await ask();

    await waitFor(() => expect(api.searchInDataExplore).toHaveBeenCalledOnce());
    expect(saveSelection).toHaveBeenCalledOnce();
  });

  it("keeps the save when the answer then fails", async () => {
    api.searchInDataExplore.mockRejectedValue(new Error("Gateway down"));
    const saveSelection = vi.fn().mockResolvedValue(true);
    inConversation(["ds-2"], saveSelection);

    await click("Use these datasets");
    await waitFor(() => expect(screen.queryByText(/^Working:/)).toBeNull());

    expect(saveSelection).toHaveBeenCalledExactlyOnceWith("conv-1", ["ds-2"]);
  });

  const askedWith = (
    conversationId: string,
    query: string,
    datasetIds: string[],
  ) => ({
    conversationOptions: { conversationId, autoCreateConversation: false },
    project: { fields: ["question", "data", "status", "entries"] },
    query,
    resultCount: 100,
    datasetIds,
  });

  it("sends a first question with its datasets and the new conversation", async () => {
    render(<StatefulChat selectedDatasets={["ds-1", "ds-2"]} />);

    await send("rain in Athens?");

    await waitFor(() =>
      expect(api.searchInDataExplore).toHaveBeenCalledExactlyOnceWith(
        askedWith("conv-2", "rain in Athens?", ["ds-1", "ds-2"]),
      ),
    );
  });

  it("sends a follow-up question with the datasets selected now", async () => {
    inConversation(["ds-1", "ds-2"], vi.fn().mockResolvedValue(true));
    await act(async () => {
      fireEvent.click(
        screen.getAllByRole("button", { name: "Remove ds-2" })[0],
      );
    });

    await send("and in Geneva?");

    await waitFor(() =>
      expect(api.searchInDataExplore).toHaveBeenCalledExactlyOnceWith(
        askedWith("conv-1", "and in Geneva?", ["ds-1"]),
      ),
    );
  });

  it("sends an accepted proposal as the original question", async () => {
    inConversation(["ds-2"], vi.fn().mockResolvedValue(true));

    await click("Use these datasets");

    await waitFor(() =>
      expect(api.searchInDataExplore).toHaveBeenCalledExactlyOnceWith(
        askedWith("conv-1", "average rainfall in Basel", ["ds-2"]),
      ),
    );
  });

  it("not for the first question of a new chat, which saves its datasets itself", async () => {
    const saveSelection = vi.fn().mockResolvedValue(true);
    renderChat({ selectedDatasets: ["ds-1"], saveSelection });

    await send();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/chat/conv-2"));

    expect(saveSelection).not.toHaveBeenCalled();
  });

  it("not for a question without datasets in a new chat", async () => {
    api.persistConversation.mockResolvedValue({ id: "conv-2" });
    api.searchCrossDataset.mockResolvedValue({ result: [] });
    const saveSelection = vi.fn().mockResolvedValue(true);
    renderChat({ selectedDatasets: [], saveSelection });

    await send("rainfall in Zurich");
    await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalledOnce());

    expect(saveSelection).not.toHaveBeenCalled();
  });

  it("not when the selection only changes", async () => {
    const saveSelection = vi.fn().mockResolvedValue(true);
    inConversation(["ds-1", "ds-2"], saveSelection);

    await click("Toggle Basel weather");
    await click("Deselect All");

    expect(saveSelection).not.toHaveBeenCalled();
  });
});
