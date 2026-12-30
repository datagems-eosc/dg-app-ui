"use client";

import ChatInitialView from "@ui/chat/ChatInitialView";
import { ChatInput, type ChatInputRef } from "@ui/chat/ChatInput";
import ChatMessages from "@ui/chat/ChatMessages";
import { ChatMessagesSkeleton } from "@ui/chat/ChatMessagesSkeleton";
import type { ChatWorkingStep } from "@ui/chat/chatWorkingStatus";
import { ErrorMessage } from "@ui/ErrorMessage";
import { InlineNotice } from "@ui/Notice";
import { useRouter } from "next/navigation";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ConversationMessage } from "@/app/chat/page";
import { APP_ROUTES } from "@/config/appUrls";
import { useCollections } from "@/contexts/CollectionsContext";
import type { Dataset } from "@/data/dataset";
import { useApi } from "@/hooks/useApi";
import { useDatasetDetails } from "@/hooks/useDatasetDetails";
import { ApiErrorMessage, uiMessageOr } from "@/lib/apiErrors";
import { collectionSelection } from "@/lib/chatSelection/collection";
import { loadGlobalPermissions } from "@/lib/chatSelection/globalPermissions";
import {
  COLLECTION_EMPTY_NOTICE,
  COLLECTION_FAILED_NOTICE,
  dropNotice,
  type ResolvedHandover,
} from "@/lib/chatSelection/resolve";
import { type FirstTurn, firstTurns } from "@/lib/firstTurns";
import { type ShownError, shownError } from "@/lib/gatewayError";
import { handoffStore } from "@/lib/intentRouting/handoffStore";
import { logError } from "@/lib/logger";
import { alignWithStoredTurn, mergeMessages } from "@/lib/messageMergeUtils";
import {
  parseConversationMessage,
  temporaryMessageId,
} from "@/lib/messageUtils";
import { onNewChatRequested } from "@/lib/newChatRequest";
import { getNavigationUrl } from "@/lib/utils";
import type { Message } from "@/types/chat";
import type { ApiCollection, Collection } from "@/types/collection";
import { PowerSearchProvider } from "../PowerSearch/PowerSearchContext";
import SelectedDatasetsPanel from "../SelectedDatasetsPanel";
import ChatDatasetPicker from "./ChatDatasetPicker";
import {
  answerFromDatasets,
  type ChatReply,
  createConversation,
  findDatasets,
} from "./chatRequests";
import { useChatPowerSearch } from "./useChatPowerSearch";
import { useFollowUpSuggestions } from "./useFollowUpSuggestions";

interface ChatProps {
  selectedDatasets: string[];
  selectedDatasetNames?: Record<string, string>;
  selectionNotice?: string;
  isSelectionLoading?: boolean;
  onSelectedDatasetsChange: (selected: string[]) => void;
  followSelection?: (selected: readonly string[]) => void;
  conversationId?: string | null;
  firstTurn?: FirstTurn;
  initialMessages?: ConversationMessage[]; // undefined while loading, [] when loaded and empty
  historyError?: ShownError;
  /** The conversation continues beyond `initialMessages`. */
  hasLaterMessages?: boolean;
  showConversationName?: boolean;
  hideCollectionActions?: boolean;
  initialCollectionId?: string | null; // Collection ID from URL parameter
  /** A pending Home question handoff (UI #352), submitted at most once. */
  initialHandoff?: { id: string; originalQuery: string };
  saveSelection?: (
    conversationId: string,
    datasetIds: string[],
  ) => Promise<unknown>;
}

const resolveProposal = (message: Message): Message =>
  message.datasetProposal
    ? { ...message, datasetProposalResolved: true }
    : message;

function chatInputPlaceholder(selectedCount: number): string {
  if (selectedCount === 0) {
    return "Ask a question and I'll find datasets to answer it...";
  }
  return selectedCount === 1
    ? "Ask about your selected dataset..."
    : `Ask about your ${selectedCount} selected datasets...`;
}

const PANEL_SLIDE_MS = 300;
const PANEL_MOTION = "duration-300 ease-in-out motion-reduce:transition-none";

export default function Chat({
  selectedDatasets,
  selectedDatasetNames,
  selectionNotice,
  isSelectionLoading = false,
  onSelectedDatasetsChange,
  followSelection,
  conversationId,
  firstTurn,
  initialMessages,
  historyError,
  hasLaterMessages = false,
  showConversationName = true,
  hideCollectionActions = false,
  initialCollectionId = null,
  initialHandoff,
  saveSelection,
}: ChatProps) {
  // Store only Message[] for UI rendering
  const [messages, setMessages] = useState<Message[]>(
    firstTurn?.messages ?? [],
  );
  const [firstTurnIds] = useState(
    () => new Set(firstTurn?.messages.map((message) => message.id)),
  );
  const askedBeforeHistoryRef = useRef<string | null>(null);
  const [failedQuestionId, setFailedQuestionId] = useState<string>();
  const createdConversationRef = useRef<string | null>(null);
  const [isHistoryPending, setIsHistoryPending] = useState(
    Boolean(conversationId),
  );
  const isMessagesLoading = isHistoryPending && !historyError;
  const [isGeneratingAIResponse, setIsGeneratingAIResponse] = useState(false);
  const [workingStep, setWorkingStep] = useState<ChatWorkingStep>("discovery");

  // Collections state
  const {
    apiCollections,
    extraCollections,
    isLoadingApiCollections,
    apiCollectionsError,
    managedError,
    refreshAllCollections,
  } = useCollections();
  const pickerCollections: React.ComponentProps<
    typeof ChatInput
  >["collections"] = {
    apiCollections: apiCollectionsError ? [] : apiCollections,
    extraCollections,
    collections: [],
    isLoading: isLoadingApiCollections,
    failure: apiCollectionsError
      ? {
          error: apiCollectionsError,
          scope: managedError ? "all" : "platform",
          retry: refreshAllCollections,
        }
      : undefined,
  };
  const [selectedCollection, setSelectedCollection] =
    useState<Collection | null>(null);

  const [isTablet, setIsTablet] = useState(false);

  // State for sources panel
  const [messageRelatedDatasets, setMessageRelatedDatasets] = useState<
    string[]
  >([]);
  const [isSourcesPanel, setIsSourcesPanel] = useState(false);
  const datasets = useDatasetDetails(
    Array.from(new Set([...selectedDatasets, ...messageRelatedDatasets])),
  );

  const api = useApi();
  const { answerArrived, answerStored, historyOpened } = useFollowUpSuggestions(
    {
      api,
      conversationId,
      updateAnswer: (answerId, state) =>
        setMessages((prev) =>
          prev.map((msg) => (msg.id === answerId ? { ...msg, ...state } : msg)),
        ),
    },
  );

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const newChatCountRef = useRef(0);
  useEffect(() => {
    if (conversationId) return;
    return onNewChatRequested(() => {
      newChatCountRef.current += 1;
      createdConversationRef.current = null;
      setMessages([]);
      setFailedQuestionId(undefined);
      setError(null);
      setIsLoading(false);
      setIsGeneratingAIResponse(false);
    });
  }, [conversationId]);

  // Sync messages with initialMessages when it changes
  useEffect(() => {
    if (Array.isArray(initialMessages)) {
      const isContinued =
        hasLaterMessages ||
        (!!conversationId && askedBeforeHistoryRef.current === conversationId);
      askedBeforeHistoryRef.current = null;
      if (initialMessages.length > 0) {
        const parsed = initialMessages
          .filter((msg) => msg.kind >= 0 && msg.kind <= 3)
          .map((msg, idx) => parseConversationMessage(msg, idx))
          .map((msg, idx, turns) =>
            isContinued || idx < turns.length - 1 ? resolveProposal(msg) : msg,
          );
        historyOpened(parsed);

        setMessages((prevMessages) =>
          mergeMessages(
            parsed,
            prevMessages.filter((message) => !firstTurnIds.has(message.id)),
          ),
        );
      }
      setIsHistoryPending(false);
    }
  }, [initialMessages, hasLaterMessages, conversationId]);

  const shownMessages = useMemo(
    () =>
      isMessagesLoading
        ? messages.map((message) =>
            firstTurnIds.has(message.id) ? resolveProposal(message) : message,
          )
        : messages,
    [isMessagesLoading, messages, firstTurnIds],
  );

  const [inputValue, setInputValue] = useState("");
  const [showAddDatasetsModal, setShowAddDatasetsModal] = useState(false);
  // On mobile, do not show SelectedDatasetsPanel by default
  const [showSelectedPanel, setShowSelectedPanel] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ShownError | null>(null);
  const [selectedDatasetNamesMap, setSelectedDatasetNamesMap] = useState<
    Record<string, string>
  >({});
  const router = useRouter();
  const { powerSearch } = useChatPowerSearch({
    powerSearchGateway: api.powerSearchGateway,
    sessionPrincipalId: api.sessionPrincipalId,
    datasetIds: selectedDatasets,
  });

  // Determine initial visibility of the right panel responsively (show on >= sm)
  useLayoutEffect(() => {
    if (typeof window !== "undefined") {
      const mq = window.matchMedia("(min-width: 640px)");
      // For tablets (>=640 and <1024) do NOT open by default; only open by default on >=1024
      setShowSelectedPanel(window.innerWidth >= 1024);
      setIsTablet(window.innerWidth >= 640 && window.innerWidth < 1024);
      const handler = (_e: MediaQueryListEvent) => {
        // Re-evaluate based on current width
        setShowSelectedPanel(window.innerWidth >= 1024);
        setIsTablet(window.innerWidth >= 640 && window.innerWidth < 1024);
      };
      try {
        mq.addEventListener("change", handler);
        return () => mq.removeEventListener("change", handler);
      } catch {
        // Safari fallback
        mq.addListener(handler as any);
        return () => mq.removeListener(handler as any);
      }
    }
  }, []);

  const [localNotice, setLocalNotice] = useState<{
    text: string;
    selection: string;
  }>();
  const [isFirstTurnNoticeCurrent, setIsFirstTurnNoticeCurrent] =
    useState(true);
  const raiseNotice = useCallback(
    (text: string | undefined, selection: string[]) => {
      setIsFirstTurnNoticeCurrent(false);
      setLocalNotice(text ? { text, selection: selection.join() } : undefined);
    },
    [],
  );
  const firstTurnNotice =
    isFirstTurnNoticeCurrent &&
    firstTurn?.datasetIds.join() === selectedDatasets.join()
      ? firstTurn.notice
      : undefined;
  const notice =
    (localNotice?.selection === selectedDatasets.join()
      ? localNotice.text
      : undefined) ??
    selectionNotice ??
    firstTurnNotice;

  useEffect(() => {
    if (notice) setShowSelectedPanel(true);
  }, [notice]);

  // Keep isTablet updated on resize
  useEffect(() => {
    const onResize = () => {
      setIsTablet(window.innerWidth >= 640 && window.innerWidth < 1024);
      // Keep default auto-open only for >=1024
      setShowSelectedPanel(window.innerWidth >= 1024);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const sourcesResetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const openPanel = useCallback(
    (content: "selection" | "sources") => {
      clearTimeout(sourcesResetTimer.current);
      setIsSourcesPanel(content === "sources");
      setShowSelectedPanel(true);
      if (isTablet) {
        window.dispatchEvent(new CustomEvent("requestCloseSidebarForTablet"));
      }
    },
    [isTablet],
  );
  const openSelectionPanel = useCallback(
    () => openPanel("selection"),
    [openPanel],
  );
  const closePanel = useCallback(() => {
    setShowSelectedPanel(false);
    clearTimeout(sourcesResetTimer.current);
    sourcesResetTimer.current = setTimeout(
      () => setIsSourcesPanel(false),
      PANEL_SLIDE_MS,
    );
  }, []);

  const closePanelRef = useRef<HTMLButtonElement>(null);
  const selectionCountRef = useRef<HTMLButtonElement>(null);
  const movePanelFocusRef = useRef(false);
  useEffect(() => {
    if (!movePanelFocusRef.current) return;
    movePanelFocusRef.current = false;
    const focused = document.activeElement;
    if (focused !== document.body && focused !== closePanelRef.current) return;
    const target = showSelectedPanel
      ? closePanelRef.current
      : selectionCountRef.current;
    target?.focus({ preventScroll: true });
  }, [showSelectedPanel]);

  const changeSelection = useCallback(
    (ids: string[]) => {
      onSelectedDatasetsChange(ids);
      followSelection?.(ids);
    },
    [onSelectedDatasetsChange, followSelection],
  );

  const collectionPickRef = useRef(0);
  const [isCollectionLoading, setIsCollectionLoading] = useState(false);

  const handleSelectCollection = useCallback(
    async (collection: Collection | null) => {
      setSelectedCollection(collection);
      const pick = ++collectionPickRef.current;

      if (!collection) {
        setIsCollectionLoading(false);
        changeSelection([]);
        setSelectedDatasetNamesMap({});
        return;
      }

      setIsCollectionLoading(true);
      let resolved: ResolvedHandover | undefined;
      try {
        resolved = await collectionSelection(
          api,
          collection,
          await loadGlobalPermissions(api, api.sessionPrincipalId),
        );
      } catch (error) {
        logError("Failed to load datasets for collection", error);
      }
      if (pick !== collectionPickRef.current) return;
      setIsCollectionLoading(false);

      const ids = resolved?.ids ?? [];
      if (ids.length === 0) setSelectedCollection(null);
      setSelectedDatasetNamesMap(resolved?.names ?? {});
      raiseNotice(
        !resolved
          ? COLLECTION_FAILED_NOTICE
          : ids.length === 0 && resolved.dropped === 0
            ? COLLECTION_EMPTY_NOTICE
            : dropNotice("collection", resolved.dropped),
        ids,
      );
      changeSelection(ids);

      if (ids.length > 0) openSelectionPanel();
    },
    [api, changeSelection, openSelectionPanel, raiseNotice],
  );

  // Close right-side panel when sidebar opens on tablets
  useEffect(() => {
    const handleSidebarOpenedForTablet = () => {
      if (isTablet) {
        if (showSelectedPanel) {
          closePanel();
        }
      }
    };
    window.addEventListener(
      "sidebarOpenedForTablet",
      handleSidebarOpenedForTablet,
    );
    return () => {
      window.removeEventListener(
        "sidebarOpenedForTablet",
        handleSidebarOpenedForTablet,
      );
    };
  }, [isTablet, showSelectedPanel, closePanel]);

  const appliedInitialCollectionRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      !initialCollectionId ||
      appliedInitialCollectionRef.current === initialCollectionId
    ) {
      return;
    }
    const targetCollection = [...apiCollections, ...extraCollections].find(
      (collection) => collection.id === initialCollectionId,
    );
    if (!targetCollection) return;
    appliedInitialCollectionRef.current = initialCollectionId;
    if (selectedCollection?.id !== targetCollection.id) {
      handleSelectCollection(targetCollection);
    }
  }, [
    initialCollectionId,
    apiCollections,
    extraCollections,
    handleSelectCollection,
    selectedCollection,
  ]);

  // Add effect to detect collection from messages and set it automatically
  useEffect(() => {
    if (
      messages.length > 0 &&
      (apiCollections.length > 0 || extraCollections.length > 0)
    ) {
      const hasDatasetTurn = messages.some(
        (msg) =>
          (msg.type === "ai" ? msg.relatedDatasetIds : msg.datasetIds)?.length,
      );

      if (hasDatasetTurn) {
        // Try to find a matching collection
        const allCollections = [...apiCollections, ...extraCollections];
        const matchingCollection = allCollections.find((collection) => {
          let collectionDatasetIds: string[] = [];

          if (
            "datasets" in collection &&
            collection.datasets &&
            Array.isArray(collection.datasets) &&
            collection.datasets.length > 0
          ) {
            const apiCollection = collection as ApiCollection;
            collectionDatasetIds =
              apiCollection.datasets
                ?.map((dataset) => dataset.id)
                .filter((id): id is string => !!id) || [];
          }
          // Handle API collections with datasets array
          else if (
            "datasets" in collection &&
            collection.datasets &&
            collection.datasets.length > 0
          ) {
            collectionDatasetIds = collection.datasets
              .map((dataset) => dataset.id)
              .filter((id): id is string => !!id);
          }
          // Handle user collections with datasetIds array
          else if (collection.datasetIds && collection.datasetIds.length > 0) {
            collectionDatasetIds = collection.datasetIds.filter(
              (id): id is string => !!id,
            );
          }

          // Check if the current selected datasets match this collection exactly
          if (
            collectionDatasetIds.length === selectedDatasets.length &&
            collectionDatasetIds.length > 0
          ) {
            const allMatch = selectedDatasets.every((id) =>
              collectionDatasetIds.includes(id),
            );
            return allMatch;
          }
          return false;
        });

        // Only auto-set collection if none is currently selected
        if (matchingCollection && !selectedCollection) {
          setSelectedCollection(matchingCollection);
        }
      }
    }
  }, [
    messages,
    apiCollections,
    extraCollections,
    selectedDatasets,
    selectedCollection,
  ]);

  const saveBeforeAsking = async (id: string, datasetIds: string[]) => {
    if (!api.hasToken) return;
    try {
      await saveSelection?.(id, datasetIds);
    } catch {}
  };

  const dropFailedQuestion = () => {
    if (!failedQuestionId) return;
    setFailedQuestionId(undefined);
    setMessages((prev) => prev.filter(({ id }) => id !== failedQuestionId));
  };

  const appendQuestion = (question: Message) => {
    dropFailedQuestion();
    if (!initialMessages) {
      askedBeforeHistoryRef.current = conversationId ?? null;
    }
    setMessages((prev) => [...prev.map(resolveProposal), question]);
  };

  const appendReply = (asked: Message, reply: Message) => {
    if (reply.datasetProposal) askedBeforeHistoryRef.current = null;
    setMessages((prev) => [
      ...prev.map((message) => (message.id === asked.id ? asked : message)),
      reply,
    ]);
  };

  const selectFoundDatasets = ({ reply, datasetIds, notice }: ChatReply) => {
    raiseNotice(notice, datasetIds);
    if (!reply.datasetProposal) return;
    setSelectedDatasetNamesMap(
      Object.fromEntries(
        reply.datasetProposal.map((dataset) => [dataset.id, dataset.title]),
      ),
    );
    onSelectedDatasetsChange(datasetIds);
  };

  const sendMessage = async (text: string) => {
    if (!text.trim()) return;
    const newChatCount = newChatCountRef.current;
    const hasLeftNewChat = () =>
      !conversationId &&
      (!isMountedRef.current || newChatCountRef.current !== newChatCount);
    const datasetIds = [...selectedDatasets];
    const question: Message = {
      id: temporaryMessageId("question"),
      type: "user",
      content: text,
      timestamp: new Date(),
    };
    appendQuestion(question);
    setInputValue("");
    setError(null);
    setIsLoading(true);
    setIsGeneratingAIResponse(true);
    setWorkingStep(datasetIds.length > 0 ? "in-dataset" : "discovery");

    try {
      if (!api.hasToken) throw new Error(ApiErrorMessage.NO_AUTH_TOKEN_FOUND);
      const existingId = conversationId ?? createdConversationRef.current;
      if (existingId) await saveBeforeAsking(existingId, datasetIds);
      const id =
        existingId ?? (await createConversation(api, text, datasetIds));
      if (!hasLeftNewChat()) createdConversationRef.current = id;
      const chatReply =
        datasetIds.length > 0
          ? await answerFromDatasets(api, id, text, datasetIds)
          : await findDatasets(api, id, text);
      if (hasLeftNewChat()) return;
      if (datasetIds.length === 0) selectFoundDatasets(chatReply);
      const { reply, notice, isAnswered } = chatReply;
      const asked = alignWithStoredTurn(question, reply);
      appendReply(asked, reply);
      if (conversationId) {
        if (isAnswered) answerArrived(reply.id, text);
      } else {
        if (isAnswered) answerStored(id, text);
        firstTurns.put({
          conversationId: id,
          messages: [asked, reply],
          datasetIds: chatReply.datasetIds,
          notice,
        });
        router.push(getNavigationUrl(`/chat/${id}`));
      }
    } catch (err: unknown) {
      if (hasLeftNewChat()) return;
      setFailedQuestionId(question.id);
      setError(
        shownError(err, uiMessageOr(err, ApiErrorMessage.UNEXPECTED_ERROR)),
      );
    } finally {
      if (!hasLeftNewChat()) {
        setIsLoading(false);
        setIsGeneratingAIResponse(false);
      }
    }
  };

  const handleSendMessage = () => sendMessage(inputValue);

  // Submit a Home handoff once the session is ready. `consume` succeeds for
  // the first caller only, so remounts and Back never send it twice; the
  // handoff id leaves the URL before the conversation is created. The
  // original text is also the discovery query: Gateway stores that text as
  // the conversation's question, and analysis later reads it from history.
  useEffect(() => {
    if (!initialHandoff || !api.hasToken || conversationId) return;
    if (!handoffStore.consume(initialHandoff.id)) return;
    router.replace(getNavigationUrl(APP_ROUTES.CHAT));
    void sendMessage(initialHandoff.originalQuery);
  }, [initialHandoff, api.hasToken, conversationId]);

  const _handleBackToBrowse = () => {
    router.push(getNavigationUrl(APP_ROUTES.BROWSE));
  };

  const handleClosePanel = () => {
    movePanelFocusRef.current = true;
    closePanel();
  };

  // Handler for sources button click
  const handleSourcesClick = (messageId: string) => {
    // Find the message and extract related datasets
    const message = messages.find((m) => m.id === messageId);
    if (message?.sources && message.relatedDatasetIds) {
      setMessageRelatedDatasets(message.relatedDatasetIds);
      openPanel("sources");
    }
  };

  const chatInputRef = React.useRef<ChatInputRef>(null);

  const handleDeselectAll = () => {
    changeSelection([]);
    setSelectedCollection(null);
  };

  const handleRecommendationClick = (recommendation: string) => {
    setInputValue(recommendation);
    setTimeout(() => {
      chatInputRef.current?.setCursorToEnd();
    }, 0);
  };

  const handleDatasetProposalConfirm = async (proposalMessageId: string) => {
    const sortedMessages = [...shownMessages].sort((a, b) => {
      const aISO =
        a.timestamp instanceof Date ? a.timestamp.toISOString() : a.timestamp;
      const bISO =
        b.timestamp instanceof Date ? b.timestamp.toISOString() : b.timestamp;
      return aISO.localeCompare(bISO);
    });

    const proposalIndex = sortedMessages.findIndex(
      (m) => m.id === proposalMessageId,
    );
    const proposalMessage =
      proposalIndex >= 0 ? sortedMessages[proposalIndex] : undefined;

    if (
      !proposalMessage ||
      !proposalMessage.datasetProposal ||
      proposalMessage.datasetProposal.length === 0
    ) {
      return;
    }

    if (
      proposalMessage.datasetProposalSubmitting ||
      proposalMessage.datasetProposalResolved
    ) {
      return;
    }

    const previousUserQuestion = [...sortedMessages]
      .slice(0, proposalIndex)
      .reverse()
      .find((m) => m.type === "user")?.content;

    if (!previousUserQuestion) {
      setError({ text: "Missing original question for dataset confirmation." });
      return;
    }

    const datasetIds = [...selectedDatasets];

    if (!conversationId || datasetIds.length === 0) {
      setError({ text: "Conversation or dataset context is missing." });
      return;
    }

    setMessages((prev) =>
      prev.map((m) =>
        m.id === proposalMessageId
          ? { ...m, datasetProposalSubmitting: true }
          : m,
      ),
    );

    const simulatedUserMessage: Message = {
      id: temporaryMessageId("sim-user"),
      type: "user",
      content: previousUserQuestion,
      timestamp: new Date(),
      datasetIds,
    };

    setMessages((prev) => [...prev, simulatedUserMessage]);
    setIsLoading(true);
    setIsGeneratingAIResponse(true);
    setWorkingStep("in-dataset");
    setError(null);

    try {
      await saveBeforeAsking(conversationId, datasetIds);
      const { reply: answer } = await answerFromDatasets(
        api,
        conversationId,
        previousUserQuestion,
        datasetIds,
      );

      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === proposalMessageId
            ? {
                ...m,
                datasetProposalSubmitting: false,
                datasetProposalResolved: true,
              }
            : m,
        ),
        answer,
      ]);
      answerArrived(answer.id, previousUserQuestion);
    } catch (err: unknown) {
      setError(
        shownError(err, uiMessageOr(err, ApiErrorMessage.UNEXPECTED_ERROR)),
      );
      setMessages((prev) =>
        prev.map((m) =>
          m.id === proposalMessageId
            ? { ...m, datasetProposalSubmitting: false }
            : m,
        ),
      );
    } finally {
      setIsLoading(false);
      setIsGeneratingAIResponse(false);
    }
  };

  const handleRemoveSelectedDataset = (id: string) => {
    const newSelectedDatasets = selectedDatasets.filter(
      (datasetId) => datasetId !== id,
    );
    changeSelection(newSelectedDatasets);

    if (newSelectedDatasets.length === 0) {
      setSelectedCollection(null);
    }
  };

  const addToSelection = (added: Pick<Dataset, "id" | "title">[]) => {
    const addedNames = Object.fromEntries(
      added.map(({ id, title }) => [id, title]),
    );
    setSelectedDatasetNamesMap((prev) => ({ ...prev, ...addedNames }));
    changeSelection([
      ...new Set([...selectedDatasets, ...added.map(({ id }) => id)]),
    ]);
  };

  const handleDatasetProposalToggle = (id: string, title: string) => {
    if (selectedDatasets.includes(id)) {
      handleRemoveSelectedDataset(id);
      return;
    }
    addToSelection([{ id, title }]);
  };

  const handleAddDatasets = (added: Dataset[]) => {
    addToSelection(added);
    openSelectionPanel();
  };

  // Helper: Only disable input when loading or generating AI response
  const isInputDisabled =
    isLoading ||
    isGeneratingAIResponse ||
    isSelectionLoading ||
    isCollectionLoading;
  const selectionCount = showSelectedPanel
    ? undefined
    : {
        count:
          isSelectionLoading || isCollectionLoading
            ? undefined
            : selectedDatasets.length,
        onOpen: () => {
          movePanelFocusRef.current = true;
          openSelectionPanel();
        },
        buttonRef: selectionCountRef,
      };

  // The working status is the waiting indicator; the input only shows its own while none is up
  const isInputSending = isLoading && !isGeneratingAIResponse;
  const selectionReadOnly = hideCollectionActions || isSourcesPanel;

  // Add scroll-to-bottom for messages
  const messagesEndRef = React.useRef<HTMLDivElement>(null);
  // Scroll-to-bottom removed as per request

  return (
    <div className="relative">
      {/* Main Chat Area */}
      <div
        className={`flex-1 flex flex-col relative ${isMessagesLoading ? "" : `transition-[padding] ${PANEL_MOTION}`} ${showSelectedPanel ? "sm:pr-[380px]" : ""}`}
      >
        {/* Header */}
        <div className="bg-white flex-shrink-0 py-6 z-10">
          {/* Conversation Name */}
          {showConversationName && conversationId && (
            <div className="text-center py-4 px-6 border-b border-gray-100">
              {isMessagesLoading && messages.length === 0 ? (
                <div className="h-6 bg-slate-200 rounded animate-pulse max-w-md mx-auto" />
              ) : (
                messages.length > 0 &&
                messages[0].type === "user" && (
                  <h2 className="text-H2-20-semibold text-blue-700 truncate">
                    {messages[0].content}
                  </h2>
                )
              )}
            </div>
          )}
        </div>

        {/* Messages Area - Scrollable with padding for fixed input */}
        <div className="flex-1 bg-white pb-35 md:pb-40">
          {isMessagesLoading && messages.length === 0 ? (
            <ChatMessagesSkeleton />
          ) : (
            (messages.length > 0 || isGeneratingAIResponse) && (
              <div
                className={`${messages.length === 0 && isGeneratingAIResponse ? "min-h-[200px]" : "min-h-0"}`}
                ref={messagesEndRef}
              >
                <PowerSearchProvider
                  key={api.sessionPrincipalId}
                  value={powerSearch}
                >
                  <ChatMessages
                    messages={shownMessages}
                    isMessagesLoading={isMessagesLoading}
                    pendingStep={
                      isGeneratingAIResponse ? workingStep : undefined
                    }
                    messagesEndRef={messagesEndRef}
                    onSourcesClick={handleSourcesClick}
                    onRecommendationClick={handleRecommendationClick}
                    onDatasetProposalConfirm={handleDatasetProposalConfirm}
                    onDatasetProposalToggle={handleDatasetProposalToggle}
                    selectedDatasetIds={selectedDatasets}
                    isRequestPending={isInputDisabled}
                  />
                </PowerSearchProvider>
              </div>
            )
          )}
          {historyError && (
            <div
              role="alert"
              className="px-4 py-4 sm:px-6 text-sm text-red-500 break-words"
            >
              <div className="max-w-4xl mx-auto">
                <ErrorMessage error={historyError} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Centered ChatInitialView for default state */}
      {!conversationId &&
        messages.length === 0 &&
        !isMessagesLoading &&
        !isGeneratingAIResponse && (
          <div
            className={`fixed inset-0 flex flex-col items-center justify-center z-10 pl-4 sm:pl-6 pointer-events-none transition-[padding,left] ${PANEL_MOTION} ${showSelectedPanel ? "sm:pr-[404px]" : "pr-4 sm:pr-6"}`}
            style={{
              left: "var(--sidebar-offset)",
              top: "100px",
              bottom: "200px",
            }}
          >
            <div className="pointer-events-auto">
              <ChatInitialView
                hasSelectedDatasets={selectedDatasets.length > 0}
              />
            </div>
          </div>
        )}

      {/* Centered ChatInput for default state */}
      {!conversationId &&
        messages.length === 0 &&
        !isMessagesLoading &&
        !isGeneratingAIResponse && (
          <div
            className={`fixed left-[var(--sidebar-offset)] right-0 px-4 sm:px-6 transition-[padding,left] ${PANEL_MOTION} ${showSelectedPanel ? "sm:pr-[404px]" : "pr-4 sm:pr-6"}`}
            style={{ top: "50%", transform: "translateY(50px)" }}
          >
            <div className="w-full max-w-md sm:max-w-4xl mx-auto">
              <ChatInput
                ref={chatInputRef}
                value={inputValue}
                onChange={setInputValue}
                onSend={handleSendMessage}
                collections={pickerCollections}
                selectedCollection={selectedCollection}
                onSelectCollection={handleSelectCollection}
                selection={selectionCount}
                isLoading={isInputSending}
                disabled={isInputDisabled}
                error={error}
                placeholder={chatInputPlaceholder(selectedDatasets.length)}
              />
            </div>
          </div>
        )}

      {/* Chat Input - Fixed at bottom for when messages exist */}
      {(conversationId ||
        messages.length > 0 ||
        isMessagesLoading ||
        isGeneratingAIResponse) && (
        <div
          className={`fixed bottom-0 left-[var(--sidebar-offset)] right-0 px-4 sm:px-6 py-4 bg-white z-20 transition-[padding,left] ${PANEL_MOTION} ${showSelectedPanel ? "sm:pr-[404px]" : "pr-4 sm:pr-6"}`}
        >
          <div className="w-full max-w-md sm:max-w-4xl mx-auto">
            <ChatInput
              ref={chatInputRef}
              value={inputValue}
              onChange={setInputValue}
              onSend={handleSendMessage}
              collections={pickerCollections}
              selectedCollection={selectedCollection}
              onSelectCollection={handleSelectCollection}
              selection={selectionCount}
              isLoading={isInputSending}
              disabled={isInputDisabled}
              error={error}
              placeholder={chatInputPlaceholder(selectedDatasets.length)}
            />
          </div>
        </div>
      )}

      {/* Selected Datasets Panel - Under header, fixed on right side */}
      <div
        inert={!showSelectedPanel}
        className={`fixed right-0 bottom-0 top-18 z-40 w-full sm:w-[380px] ${PANEL_MOTION} ${showSelectedPanel ? "translate-x-0 transition-[translate]" : "translate-x-full invisible transition-[translate,visibility]"}`}
      >
        <SelectedDatasetsPanel
          selectedDatasetIds={
            isSourcesPanel ? messageRelatedDatasets : selectedDatasets
          }
          datasets={datasets}
          onRemoveDataset={handleRemoveSelectedDataset}
          onDeselectAll={selectionReadOnly ? undefined : handleDeselectAll}
          onClose={handleClosePanel}
          closeButtonRef={closePanelRef}
          selectedDatasetNamesMap={{
            ...selectedDatasetNames,
            ...selectedDatasetNamesMap,
          }}
          hideRemoveDataset={selectionReadOnly}
          isRemoveDisabled={isInputDisabled}
          onAddDatasets={
            selectionReadOnly ? undefined : () => setShowAddDatasetsModal(true)
          }
          isAddDisabled={isInputDisabled}
          notice={
            notice && !isSourcesPanel ? (
              <InlineNotice tone="caution" title={notice} />
            ) : undefined
          }
          customHeaderTitle={
            isSourcesPanel
              ? `Sources (${messageRelatedDatasets.length})`
              : undefined
          }
        />
      </div>

      {showAddDatasetsModal && (
        <ChatDatasetPicker
          alreadyInChat={selectedDatasets}
          isAddDisabled={isInputDisabled}
          onAdd={handleAddDatasets}
          onClose={() => setShowAddDatasetsModal(false)}
        />
      )}
    </div>
  );
}
