"use client";

import ChatInitialView from "@ui/chat/ChatInitialView";
import { ChatInput, type ChatInputRef } from "@ui/chat/ChatInput";
import ChatMessages, { type FailedQuestion } from "@ui/chat/ChatMessages";
import { ChatMessagesSkeleton } from "@ui/chat/ChatMessagesSkeleton";
import type { ChatWorkingStep } from "@ui/chat/chatWorkingStatus";
import DatasetChangeWarning from "@ui/chat/DatasetChangeWarning";
import { datasetProposalPrompt } from "@ui/chat/DatasetProposalBlock";
import { ErrorMessage } from "@ui/ErrorMessage";
import { InlineNotice } from "@ui/Notice";
import { useRouter } from "next/navigation";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ConversationMessage } from "@/app/chat/page";
import { APP_ROUTES } from "@/config/appUrls";
import { useCollections } from "@/contexts/CollectionsContext";
import { useApi } from "@/hooks/useApi";
import { useDatasetDetails } from "@/hooks/useDatasetDetails";
import { ApiErrorMessage, uiMessageOr } from "@/lib/apiErrors";
import { collectionSelection } from "@/lib/chatSelection/collection";
import { loadGlobalPermissions } from "@/lib/chatSelection/globalPermissions";
import { canChatWithDataset } from "@/lib/chatSelection/permission";
import {
  COLLECTION_EMPTY_NOTICE,
  COLLECTION_FAILED_NOTICE,
  dropNotice,
  type ResolvedHandover,
} from "@/lib/chatSelection/resolve";
import { firstTurns } from "@/lib/firstTurns";
import { type ShownError, shownError } from "@/lib/gatewayError";
import { handoffStore } from "@/lib/intentRouting/handoffStore";
import { logError } from "@/lib/logger";
import { mergeMessages } from "@/lib/messageMergeUtils";
import {
  NO_DATASETS_MATCHED,
  parseConversationMessage,
  parseSearchInDataExploreResponse,
} from "@/lib/messageUtils";
import { toProposedDatasets } from "@/lib/proposedDataset";
import { getNavigationUrl } from "@/lib/utils";
import type { Message } from "@/types/chat";
import type { ApiCollection, Collection } from "@/types/collection";
import AddDatasetsModal from "../AddDatasetsModal";
import { PowerSearchProvider } from "../PowerSearch/PowerSearchContext";
import SelectedDatasetsPanel from "../SelectedDatasetsPanel";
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
  firstTurn?: Message[];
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

// Add type for cross-dataset search result
interface CrossDatasetSearchResult {
  dataset?: {
    id: string;
    code?: string;
    name: string;
    headline?: string;
    permissions?: string[];
  };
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

export default function Chat({
  selectedDatasets,
  selectedDatasetNames,
  selectionNotice,
  isSelectionLoading = false,
  onSelectedDatasetsChange,
  followSelection,
  conversationId,
  firstTurn = [],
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
  const [messages, setMessages] = useState<Message[]>(firstTurn);
  const [firstTurnIds] = useState(
    () => new Set(firstTurn.map((message) => message.id)),
  );
  const askedBeforeHistoryRef = useRef<string | null>(null);
  const [failedQuestion, setFailedQuestion] = useState<FailedQuestion>();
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

  // Add state for tracking previous datasets to detect changes
  const [previousDatasets, setPreviousDatasets] = useState<string[]>([]);
  const [showDatasetChangeWarning, setShowDatasetChangeWarning] =
    useState(false);

  const [isPanelAnimating, setIsPanelAnimating] = useState(false);
  const [isPanelClosing, setIsPanelClosing] = useState(false);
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

  const openedConversationRef = useRef(conversationId ?? null);
  useEffect(() => {
    const opened = conversationId ?? null;
    if (openedConversationRef.current === opened) return;
    openedConversationRef.current = opened;
    createdConversationRef.current = null;
    setMessages([]);
    setFailedQuestion(undefined);
    setIsHistoryPending(opened !== null);
  }, [conversationId]);

  useEffect(() => {
    if (conversationId || !failedQuestion) return;
    const startNewChat = () => {
      createdConversationRef.current = null;
      setMessages([]);
      setFailedQuestion(undefined);
    };
    window.addEventListener("newChatRequested", startNewChat);
    return () => window.removeEventListener("newChatRequested", startNewChat);
  }, [conversationId, failedQuestion]);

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
      initialMessages || historyError
        ? messages
        : messages.map((message) =>
            firstTurnIds.has(message.id) ? resolveProposal(message) : message,
          ),
    [initialMessages, historyError, messages, firstTurnIds],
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
  useEffect(() => {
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
  const raiseNotice = useCallback(
    (text: string | undefined, selection: string[]) =>
      setLocalNotice(text ? { text, selection: selection.join() } : undefined),
    [],
  );
  const notice =
    (localNotice?.selection === selectedDatasets.join()
      ? localNotice.text
      : undefined) ?? selectionNotice;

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

  const openSelectionPanel = useCallback(() => {
    setIsSourcesPanel(false);
    if (showSelectedPanel) return;
    setShowSelectedPanel(true);
    setIsPanelAnimating(true);
    setTimeout(() => setIsPanelAnimating(false), 50);
    if (isTablet) {
      window.dispatchEvent(new CustomEvent("requestCloseSidebarForTablet"));
    }
  }, [showSelectedPanel, isTablet]);

  const closePanelRef = useRef<HTMLButtonElement>(null);
  const selectionCountRef = useRef<HTMLButtonElement>(null);
  const movePanelFocusRef = useRef(false);
  useEffect(() => {
    if (!movePanelFocusRef.current) return;
    movePanelFocusRef.current = false;
    if (document.activeElement !== document.body) return;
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
      setPreviousDatasets([...selectedDatasets]);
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
    [selectedDatasets, api, changeSelection, openSelectionPanel, raiseNotice],
  );

  // Close right-side panel when sidebar opens on tablets
  useEffect(() => {
    const handleSidebarOpenedForTablet = () => {
      if (isTablet) {
        if (showSelectedPanel) {
          handleClosePanel();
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
  }, [isTablet, showSelectedPanel, handleClosePanel]);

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
      // Find the last message with dataset information (either AI with relatedDatasetIds or user with datasetIds)
      const lastMessageWithDatasets = [...messages].reverse().find((msg) => {
        const hasAIDatasets =
          msg.type === "ai" &&
          msg.relatedDatasetIds &&
          msg.relatedDatasetIds.length > 0;
        const hasUserDatasets =
          msg.type === "user" && msg.datasetIds && msg.datasetIds.length > 0;

        return hasAIDatasets || hasUserDatasets;
      });

      if (lastMessageWithDatasets) {
        // Get dataset IDs from either relatedDatasetIds (AI) or datasetIds (user)
        const messageDatasetIds =
          lastMessageWithDatasets.type === "ai"
            ? lastMessageWithDatasets.relatedDatasetIds
            : lastMessageWithDatasets.datasetIds;

        if (messageDatasetIds && messageDatasetIds.length > 0) {
          // Only update selected datasets if they don't match message datasets AND we're not in an existing conversation
          // In existing conversations, preserve user's dataset selection
          // Also don't override if user has manually selected a collection
          if (
            !conversationId &&
            !selectedCollection &&
            !arraysEqual(selectedDatasets, messageDatasetIds)
          ) {
            onSelectedDatasetsChange(messageDatasetIds);
          }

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
            else if (
              collection.datasetIds &&
              collection.datasetIds.length > 0
            ) {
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
          } else if (
            !matchingCollection &&
            selectedCollection &&
            !conversationId &&
            selectedDatasets.length > 0
          ) {
            // Only show warning for new conversations when collection doesn't match
            // Don't reset collection if datasets are being updated (e.g., after selecting a collection)
            setShowDatasetChangeWarning(true);
          }
        }
      }
    }
  }, [
    messages,
    apiCollections,
    extraCollections,
    selectedDatasets,
    conversationId,
    onSelectedDatasetsChange,
    selectedCollection,
  ]);

  // Add effect to detect dataset changes and show warning
  useEffect(() => {
    if (messages.length > 0 && previousDatasets.length > 0) {
      const hasChanged = !arraysEqual(selectedDatasets, previousDatasets);

      // Only show warning if:
      // 1. Datasets actually changed
      // 2. We're in an existing conversation (conversationId exists)
      // 3. There are messages that would be affected by the change
      if (hasChanged && conversationId && messages.length > 0) {
        setShowDatasetChangeWarning(true);
      }
    }
  }, [selectedDatasets, previousDatasets, messages.length, conversationId]);

  const saveBeforeAsking = async (id: string, datasetIds: string[]) => {
    if (!api.hasToken) return;
    try {
      await saveSelection?.(id, datasetIds);
    } catch {}
  };

  const searchInData = (id: string, query: string, datasetIds: string[]) =>
    api.searchInDataExplore({
      conversationOptions: {
        conversationId: id,
        autoCreateConversation: false,
      },
      project: {
        fields: ["question", "data", "status", "entries"],
      },
      query,
      resultCount: 100,
      datasetIds,
    });

  const askInData = async (id: string, query: string, datasetIds: string[]) => {
    await saveBeforeAsking(id, datasetIds);
    return searchInData(id, query, datasetIds);
  };

  const dropFailedQuestion = () => {
    if (!failedQuestion) return;
    setFailedQuestion(undefined);
    setMessages((prev) => prev.filter(({ id }) => id !== failedQuestion.id));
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

  const createConversation = async (name: string, datasetIds: string[]) => {
    const { id } =
      datasetIds.length > 0
        ? await api.persistConversationDeep(
            {
              name,
              conversationDatasets: datasetIds.map((datasetId) => ({
                datasetId,
              })),
            },
            "?f=id&f=etag",
          )
        : await api.persistConversation({ name }, "?f=id&f=etag");
    if (!id) throw new Error(ApiErrorMessage.NO_CONVERSATION_ID);
    return id as string;
  };

  const discoverDatasets = async (id: string, query: string) => {
    const [data, globalPermissions] = await Promise.all([
      api.searchCrossDataset({
        conversationOptions: {
          conversationId: id,
          autoCreateConversation: false,
        },
        project: {
          fields: [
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
          ],
        },
        query,
        resultCount: 100,
      }),
      loadGlobalPermissions(api, api.sessionPrincipalId),
    ]);
    const found = Array.isArray(data.result)
      ? (data.result as CrossDatasetSearchResult[])
      : [];
    const results = found.filter((item) =>
      canChatWithDataset(
        { permissions: item.dataset?.permissions },
        globalPermissions,
      ),
    );
    const kept = new Set(results.map((item) => item.dataset?.id));
    const leftOut = new Set(
      found
        .map((item) => item.dataset?.id)
        .filter((id) => typeof id === "string" && !kept.has(id)),
    );
    return {
      proposal: toProposedDatasets(results.map((item) => item.dataset)),
      leftOutCount: leftOut.size,
    };
  };

  const replyWithDatasets = async (
    id: string,
    query: string,
  ): Promise<Message> => {
    const { proposal, leftOutCount } = await discoverDatasets(id, query);
    const proposedIds = proposal.map((dataset) => dataset.id);
    raiseNotice(dropNotice("proposal", leftOutCount), proposedIds);
    if (proposal.length === 0) {
      return {
        id: `no-datasets-${Date.now()}`,
        type: "ai",
        content: NO_DATASETS_MATCHED,
        timestamp: new Date(),
      };
    }
    setSelectedDatasetNamesMap(
      Object.fromEntries(
        proposal.map((dataset) => [dataset.id, dataset.title]),
      ),
    );
    onSelectedDatasetsChange(proposedIds);
    return {
      id: `proposal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: "ai",
      content: datasetProposalPrompt(proposal.length),
      timestamp: new Date(),
      sources: proposal.length,
      relatedDatasetIds: proposedIds,
      datasetProposal: proposal,
    };
  };

  const answerFromDatasets = async (
    id: string,
    query: string,
    datasetIds: string[],
  ): Promise<Message> => {
    const answer = parseSearchInDataExploreResponse(
      await searchInData(id, query, datasetIds),
      datasetIds,
    );
    if (!answer) throw new Error(ApiErrorMessage.SEARCH_IN_DATA_FAILED);
    return answer;
  };

  const sendMessage = async (text: string) => {
    if (!text.trim()) return;
    const datasetIds = [...selectedDatasets];
    const question: Message = {
      id: `question-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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
    setPreviousDatasets(datasetIds);
    setShowDatasetChangeWarning(false);

    try {
      if (!api.hasToken) throw new Error(ApiErrorMessage.NO_AUTH_TOKEN_FOUND);
      const existingId = conversationId ?? createdConversationRef.current;
      if (existingId) await saveBeforeAsking(existingId, datasetIds);
      const id = existingId ?? (await createConversation(text, datasetIds));
      if (!conversationId) createdConversationRef.current = id;
      const reply =
        datasetIds.length > 0
          ? await answerFromDatasets(id, text, datasetIds)
          : await replyWithDatasets(id, text);
      const asked = { ...question, timestamp: reply.timestamp };
      appendReply(asked, reply);
      const isAnswered = datasetIds.length > 0 || !!reply.datasetProposal;
      if (conversationId) {
        if (isAnswered) answerArrived(reply.id, text);
      } else {
        if (isAnswered) answerStored(id, text);
        firstTurns.put({
          conversationId: id,
          messages: [asked, reply],
          datasetIds: reply.datasetProposal
            ? (reply.relatedDatasetIds ?? [])
            : datasetIds,
        });
        router.push(getNavigationUrl(`/chat/${id}`));
      }
    } catch (err: unknown) {
      setFailedQuestion({
        id: question.id,
        error: shownError(
          err,
          uiMessageOr(err, ApiErrorMessage.UNEXPECTED_ERROR),
        ),
      });
    } finally {
      setIsLoading(false);
      setIsGeneratingAIResponse(false);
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

  function handleClosePanel() {
    movePanelFocusRef.current = true;
    setIsPanelClosing(true);
    setTimeout(() => {
      setShowSelectedPanel(false);
      setIsPanelClosing(false);
      setIsSourcesPanel(false);
    }, 500); // Match the CSS transition duration
  }

  // Handler for sources button click
  const handleSourcesClick = (messageId: string) => {
    // Find the message and extract related datasets
    const message = messages.find((m) => m.id === messageId);
    if (message?.sources && message.relatedDatasetIds) {
      setMessageRelatedDatasets(message.relatedDatasetIds);
      setIsSourcesPanel(true);
      setShowSelectedPanel(true);
      // Start panel off-screen, then animate in
      setIsPanelAnimating(true);
      setTimeout(() => setIsPanelAnimating(false), 50);
      if (isTablet) {
        window.dispatchEvent(new CustomEvent("requestCloseSidebarForTablet"));
      }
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

    dropFailedQuestion();
    setMessages((prev) =>
      prev.map((m) =>
        m.id === proposalMessageId
          ? { ...m, datasetProposalSubmitting: true }
          : m,
      ),
    );

    const simulatedUserMessage: Message = {
      id: `sim-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: "user",
      content: previousUserQuestion,
      timestamp: new Date(),
      datasetIds,
    };

    setMessages((prev) => [...prev, simulatedUserMessage]);
    setPreviousDatasets(datasetIds);
    setShowDatasetChangeWarning(false);
    setIsLoading(true);
    setIsGeneratingAIResponse(true);
    setWorkingStep("in-dataset");
    setError(null);

    try {
      const apiResponse = await askInData(
        conversationId,
        previousUserQuestion,
        datasetIds,
      );
      const aiMessage = parseSearchInDataExploreResponse(
        apiResponse,
        datasetIds,
      );

      setMessages((prev) => {
        const updated = prev.map((m) =>
          m.id === proposalMessageId
            ? {
                ...m,
                datasetProposalSubmitting: false,
                datasetProposalResolved: true,
              }
            : m,
        );
        return aiMessage ? [...updated, aiMessage] : updated;
      });
      if (aiMessage) answerArrived(aiMessage.id, previousUserQuestion);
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

  const handleDatasetProposalToggle = (id: string, title: string) => {
    if (selectedDatasets.includes(id)) {
      handleRemoveSelectedDataset(id);
      return;
    }
    setSelectedDatasetNamesMap((prev) => ({ ...prev, [id]: title }));
    changeSelection([...selectedDatasets, id]);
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
        className={`flex-1 flex flex-col relative ${!isMessagesLoading ? "transition-all duration-500 ease-out" : ""} ${showSelectedPanel ? "sm:pr-[380px] max-w-[1120px] 2xl:max-w-[1400px] mx-auto" : ""}`}
        style={isMessagesLoading ? { transition: "none" } : undefined}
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
        <div
          className={`flex-1 bg-white ${showDatasetChangeWarning ? "pb-55 md:pb-40" : "pb-35 md:pb-40"}`}
        >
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
                    failedQuestion={failedQuestion}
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
                    showSelectedPanel={showSelectedPanel}
                  />
                </PowerSearchProvider>
              </div>
            )
          )}
          {historyError && (
            <div
              role="alert"
              className="mx-auto max-w-4xl px-4 py-4 text-sm text-red-500 break-words"
            >
              <ErrorMessage error={historyError} />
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
            className={`fixed inset-0 flex flex-col items-center justify-center z-10 pl-4 sm:pl-6 pointer-events-none transition-all duration-500 ease-out ${showSelectedPanel ? "sm:pr-[404px]" : "pr-4 sm:pr-6"}`}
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
            className={`fixed left-[var(--sidebar-offset)] right-0 px-4 sm:px-6 transition-all duration-500 ease-out ${showSelectedPanel ? "sm:pr-[404px]" : "pr-4 sm:pr-6"}`}
            style={{ top: "50%", transform: "translateY(50px)" }}
          >
            <div className="w-full max-w-md sm:max-w-4xl mx-auto">
              {/* Dataset Change Warning */}
              <DatasetChangeWarning isVisible={showDatasetChangeWarning} />

              <ChatInput
                ref={chatInputRef}
                value={inputValue}
                onChange={setInputValue}
                onSend={handleSendMessage}
                onAddDatasets={() => setShowAddDatasetsModal(true)}
                collections={pickerCollections}
                selectedCollection={selectedCollection}
                onSelectCollection={handleSelectCollection}
                selection={selectionCount}
                isLoading={isInputSending}
                disabled={isInputDisabled}
                error={error}
                showAddDatasetsModal={showAddDatasetsModal}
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
          className={`fixed bottom-0 left-[var(--sidebar-offset)] right-0 px-4 sm:px-6 py-4 bg-white z-20 transition-all duration-500 ease-out ${showSelectedPanel ? "sm:pr-[404px]" : "pr-4 sm:pr-6"}`}
        >
          <div className="w-full max-w-md sm:max-w-4xl mx-auto">
            {/* Dataset Change Warning */}
            <DatasetChangeWarning isVisible={showDatasetChangeWarning} />

            <ChatInput
              ref={chatInputRef}
              value={inputValue}
              onChange={setInputValue}
              onSend={handleSendMessage}
              onAddDatasets={() => setShowAddDatasetsModal(true)}
              collections={pickerCollections}
              selectedCollection={selectedCollection}
              onSelectCollection={handleSelectCollection}
              selection={selectionCount}
              isLoading={isInputSending}
              disabled={isInputDisabled}
              error={error}
              showAddDatasetsModal={showAddDatasetsModal}
              placeholder={chatInputPlaceholder(selectedDatasets.length)}
            />
          </div>
        </div>
      )}

      {/* Selected Datasets Panel - Under header, fixed on right side */}
      {(showSelectedPanel || isPanelClosing) && (
        <div className="fixed right-0 bottom-0 top-18 z-40 w-full sm:w-[380px]">
          <div
            className={`h-full transition-transform duration-500 ease-out ${
              isPanelAnimating
                ? "translate-x-full"
                : isPanelClosing
                  ? "translate-x-full"
                  : "translate-x-0"
            }`}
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
        </div>
      )}

      {/* Add Datasets Modal */}
      <AddDatasetsModal
        isVisible={showAddDatasetsModal}
        onClose={() => setShowAddDatasetsModal(false)}
        datasets={datasets}
        onSelectedDatasetsChange={changeSelection}
      />
    </div>
  );
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((val, index) => val === sortedB[index]);
}
