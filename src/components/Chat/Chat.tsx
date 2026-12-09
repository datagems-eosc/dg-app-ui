"use client";

import { Button } from "@ui/Button";
import ChatInitialView from "@ui/chat/ChatInitialView";
import { ChatInput, type ChatInputRef } from "@ui/chat/ChatInput";
import ChatMessages from "@ui/chat/ChatMessages";
import { ChatMessagesSkeleton } from "@ui/chat/ChatMessagesSkeleton";
import type { ChatWorkingStep } from "@ui/chat/chatWorkingStatus";
import DatasetChangeWarning from "@ui/chat/DatasetChangeWarning";
import { datasetProposalPrompt } from "@ui/chat/DatasetProposalBlock";
import { InlineNotice } from "@ui/Notice";
import { Database } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import React, { useCallback, useEffect, useRef, useState } from "react";
import type { ConversationMessage } from "@/app/chat/page";
import { APP_ROUTES } from "@/config/appUrls";
import { UI_CONSTANTS } from "@/config/uiConstants";
import { useCollections } from "@/contexts/CollectionsContext";
import { useApi } from "@/hooks/useApi";
import { useDatasetDetails } from "@/hooks/useDatasetDetails";
import { ApiErrorMessage } from "@/lib/apiErrors";
import { collectionSelection } from "@/lib/chatSelection/collection";
import { loadGlobalPermissions } from "@/lib/chatSelection/globalPermissions";
import { canChatWithDataset } from "@/lib/chatSelection/permission";
import {
  COLLECTION_EMPTY_NOTICE,
  COLLECTION_FAILED_NOTICE,
  dropNotice,
  type ResolvedHandover,
} from "@/lib/chatSelection/resolve";
import { handoffStore } from "@/lib/intentRouting/handoffStore";
import { logError } from "@/lib/logger";
import { detectNewAIMessages, mergeMessages } from "@/lib/messageMergeUtils";
import {
  extractRecommendations,
  parseConversationMessage,
  parseSearchInDataExploreResponse,
} from "@/lib/messageUtils";
import { getNavigationUrl } from "@/lib/utils";
import type { Message } from "@/types/chat";
import type { ApiCollection, Collection } from "@/types/collection";
import AddDatasetsModal from "../AddDatasetsModal";
import SelectedDatasetsPanel from "../SelectedDatasetsPanel";

interface ChatProps {
  selectedDatasets: string[];
  /** Names known before the datasets' details load (a handed-over selection). */
  selectedDatasetNames?: Record<string, string>;
  /** What happened to a handed-over selection, shown under the panel header. */
  selectionNotice?: string;
  /** A handed-over selection is still being looked up: asking waits for it. */
  isSelectionLoading?: boolean;
  onSelectedDatasetsChange: (selected: string[]) => void;
  conversationId?: string | null;
  initialMessages?: ConversationMessage[]; // undefined while loading, [] when loaded and empty
  showConversationName?: boolean;
  hideCollectionActions?: boolean;
  initialCollectionId?: string | null; // Collection ID from URL parameter
  /** A pending Home question handoff (UI #352), submitted at most once. */
  initialHandoff?: { id: string; originalQuery: string };
  /**
   * Saves the datasets a question in an existing conversation is asked with
   * as the conversation's selection (D18). Awaited before the question is
   * sent; a failed save never blocks it.
   */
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
    /** The caller's own grants, e.g. `searchdataset`. */
    permissions?: string[];
  };
}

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
  conversationId,
  initialMessages,
  showConversationName = true,
  hideCollectionActions = false,
  initialCollectionId = null,
  initialHandoff,
  saveSelection,
}: ChatProps) {
  // Store only Message[] for UI rendering
  const [messages, setMessages] = useState<Message[]>([]);
  const [isMessagesLoading, setIsMessagesLoading] = useState(false);
  const [isGeneratingAIResponse, setIsGeneratingAIResponse] = useState(false);
  const [workingStep, setWorkingStep] = useState<ChatWorkingStep>("discovery");
  const [hasInitialized, setHasInitialized] = useState(false);

  // Collections state
  const { apiCollections, extraCollections, isLoadingApiCollections } =
    useCollections();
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

  const fetchedRecommendationsRef = useRef<Set<string>>(new Set());

  // Reset initialization state when conversationId changes
  useEffect(() => {
    if (conversationId) {
      setHasInitialized(false);
      setIsMessagesLoading(true);
      fetchedRecommendationsRef.current.clear();
    }
  }, [conversationId]);

  // Sync messages with initialMessages when it changes
  useEffect(() => {
    // Set loading to true when we have a conversationId but haven't initialized yet
    if (conversationId && !hasInitialized) {
      setIsMessagesLoading(true);
    }

    if (Array.isArray(initialMessages)) {
      if (initialMessages.length > 0) {
        const parsed = initialMessages
          .filter((msg) => msg.kind >= 0 && msg.kind <= 3)
          .map((msg, idx) => parseConversationMessage(msg, idx));

        setMessages((prevMessages) => {
          const newAIMessages = detectNewAIMessages(parsed, prevMessages);

          if (newAIMessages.length > 0 && isGeneratingAIResponse) {
            setIsGeneratingAIResponse(false);
          }

          const merged = mergeMessages(parsed, prevMessages);

          return merged;
        });
      } else {
        setMessages([]);
      }
      setIsMessagesLoading(false);
      setHasInitialized(true);
    }
  }, [
    initialMessages,
    conversationId,
    hasInitialized,
    isGeneratingAIResponse,
    messages.length,
  ]);

  useEffect(() => {
    // Pobierz rekomendacje tylko gdy:
    // 1. Są wiadomości
    // 2. Komponent jest zainicjalizowany (lub nie ma conversationId - nowa konwersacja)
    // 3. Nie trwa ładowanie wiadomości
    // 4. Nie trwa generowanie odpowiedzi AI (czekamy na pełne wyrenderowanie)
    if (
      messages.length > 0 &&
      (conversationId ? hasInitialized : true) &&
      !isMessagesLoading &&
      !isGeneratingAIResponse
    ) {
      const lastAIMessageIndex = [...messages]
        .reverse()
        .findIndex((msg) => msg.type === "ai");

      if (lastAIMessageIndex !== -1) {
        const actualIndex = messages.length - 1 - lastAIMessageIndex;
        const lastAIMessage = messages[actualIndex];

        if (
          lastAIMessage &&
          !lastAIMessage.recommendations &&
          !lastAIMessage.recommendationsLoading &&
          !fetchedRecommendationsRef.current.has(lastAIMessage.id)
        ) {
          const toTimestamp = (value: Date | string) =>
            value instanceof Date ? value.getTime() : new Date(value).getTime();

          const sortedByTime = messages
            .map((message, index) => ({
              message,
              timestamp: toTimestamp(message.timestamp),
              index,
            }))
            .sort((a, b) => a.timestamp - b.timestamp || a.index - b.index);

          const lastAiSortedIndex = [...sortedByTime]
            .reverse()
            .findIndex((entry) => entry.message.type === "ai");
          const lastAiEntry =
            lastAiSortedIndex === -1
              ? null
              : sortedByTime[sortedByTime.length - 1 - lastAiSortedIndex];

          const previousUserMessage =
            lastAiEntry &&
            [...sortedByTime]
              .slice(0, sortedByTime.indexOf(lastAiEntry))
              .reverse()
              .find((entry) => entry.message.type === "user")?.message;

          const currentQuery = previousUserMessage?.content ?? null;

          if (currentQuery) {
            fetchedRecommendationsRef.current.add(lastAIMessage.id);
            // Dodaj opóźnienie, aby upewnić się, że odpowiedź jest w pełni wyrenderowana
            setTimeout(() => {
              fetchRecommendationsForMessage(
                conversationId ?? null,
                lastAIMessage.id,
                currentQuery,
              );
            }, 300);
          }
        }
      }
    }
  }, [
    messages,
    conversationId,
    hasInitialized,
    isMessagesLoading,
    isGeneratingAIResponse,
  ]);
  const [inputValue, setInputValue] = useState("");
  const [showAddDatasetsModal, setShowAddDatasetsModal] = useState(false);
  // On mobile, do not show SelectedDatasetsPanel by default
  const [showSelectedPanel, setShowSelectedPanel] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDatasetNamesMap, setSelectedDatasetNamesMap] = useState<
    Record<string, string>
  >({});
  const router = useRouter();
  const api = useApi();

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

  // A drop notice raised here (proposal, collection pick) explains the
  // selection it was raised with; any other selection hides it (D10).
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

  // The notice lives in the panel, which starts closed below 1024 px; open
  // it so the notice is seen.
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

  // Show the Selected Datasets panel (not Sources), sliding in if closed.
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

  // Only the latest collection pick applies; the question box waits for it.
  const collectionPickRef = useRef(0);
  const [isCollectionLoading, setIsCollectionLoading] = useState(false);

  const handleSelectCollection = useCallback(
    async (collection: Collection | null) => {
      setPreviousDatasets([...selectedDatasets]);
      setSelectedCollection(collection);
      const pick = ++collectionPickRef.current;

      if (!collection) {
        setIsCollectionLoading(false);
        onSelectedDatasetsChange([]);
        setSelectedDatasetNamesMap({});
        return;
      }

      // Only the datasets the user may search are selected, checked and
      // named as for a hand-over (D11). A failed check selects nothing.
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
      onSelectedDatasetsChange(ids);

      if (ids.length > 0) openSelectionPanel();
    },
    [
      selectedDatasets,
      api,
      onSelectedDatasetsChange,
      openSelectionPanel,
      raiseNotice,
    ],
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

  // The address's collection is picked once per ID. A pick that selects
  // nothing clears the collection, so picking again would loop.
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

  /**
   * Saves the selection a question is asked with before it is sent (D18).
   * The save logs its own failures; the question goes out either way.
   */
  const saveBeforeAsking = async (id: string, datasetIds: string[]) => {
    try {
      await saveSelection?.(id, datasetIds);
    } catch {
      // Not blocking: the tab keeps its selection.
    }
  };

  const sendMessage = async (text: string) => {
    if (!text.trim()) return;
    setError(null);
    setIsLoading(true);
    // Show the working status as soon as the user sends a message
    setIsGeneratingAIResponse(true);
    setWorkingStep(selectedDatasets.length > 0 ? "in-dataset" : "discovery");

    // Store current datasets as previous before sending
    setPreviousDatasets([...selectedDatasets]);
    // Clear any dataset change warning since user is proceeding
    setShowDatasetChangeWarning(false);

    try {
      let newSelectedDatasets = selectedDatasets;
      let foundDatasetNames: string[] | null = null;

      // For existing conversations, use the in-data-explore API directly
      if (conversationId && selectedDatasets.length > 0) {
        const userMessage: Message = {
          id: Date.now().toString(),
          type: "user",
          content: text,
          timestamp: new Date(),
        };
        setMessages((prev) => {
          const updated = [...prev, userMessage];
          return updated;
        });

        setInputValue("");

        if (!api.hasToken) {
          setError("No authentication token found. Please log in again.");
          setIsLoading(false);
          setIsGeneratingAIResponse(false);
          return;
        }

        const payload = {
          conversationOptions: {
            conversationId: conversationId,
            autoCreateConversation: false,
          },
          project: {
            fields: ["question", "data", "status", "entries"],
          },
          query: userMessage.content,
          resultCount: 100,
          datasetIds: selectedDatasets,
        };

        await saveBeforeAsking(conversationId, payload.datasetIds);
        const apiResponse = await api.searchInDataExplore(payload);

        // Process the API response directly to create AI message
        const aiMessage = parseSearchInDataExploreResponse(
          apiResponse,
          selectedDatasets,
        );

        if (aiMessage) {
          setMessages((prev) => [...prev, aiMessage]);
        } else {
          setError(ApiErrorMessage.SEARCH_IN_DATA_FAILED);
        }

        // Hide the working status; recommendations load once it is gone
        setIsGeneratingAIResponse(false);
        setIsLoading(false);
        return;
      }

      // If no datasets are selected, call persist first, then cross-dataset search API
      if (selectedDatasets.length === 0) {
        if (!api.hasToken) {
          setError(ApiErrorMessage.NO_AUTH_TOKEN_FOUND);
          setIsLoading(false);
          setIsGeneratingAIResponse(false);
          return;
        }
        // Step 1: an open conversation keeps the question and saves its now
        // empty selection first (D18); otherwise create one.
        if (conversationId) await saveBeforeAsking(conversationId, []);
        const conversationIdFromPersist =
          conversationId ??
          (await api.persistConversation({ name: text }, "?f=id&f=etag")).id;
        if (!conversationIdFromPersist) {
          setError(ApiErrorMessage.NO_CONVERSATION_ID);
          setIsLoading(false);
          setIsGeneratingAIResponse(false);
          return;
        }
        // Step 2: Call cross-dataset search with conversationId
        const payload = {
          conversationOptions: {
            conversationId: conversationIdFromPersist,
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
              // The caller's own search grant: only searchable datasets are
              // proposed for chat.
              "dataset.permissions.searchDataset",
              "sourceId",
              "chunkId",
              "language",
              "distance",
            ],
          },
          query: text,
          resultCount: 100,
        };
        const [data, globalPermissions] = await Promise.all([
          api.searchCrossDataset(payload),
          loadGlobalPermissions(api, api.sessionPrincipalId),
        ]);
        // Discovery filters by browse only; chat needs search, so keep the
        // datasets the user may search, globally or through their own grant
        // (fail closed, as Select does).
        const found = Array.isArray(data.result)
          ? (data.result as CrossDatasetSearchResult[])
          : [];
        const results = found.filter((item) =>
          canChatWithDataset(
            { permissions: item.dataset?.permissions },
            globalPermissions,
          ),
        );
        // Results are per passage: count each left-out dataset once.
        const kept = new Set(results.map((item) => item.dataset?.id));
        const leftOut = new Set(
          found
            .map((item) => item.dataset?.id)
            .filter((id) => typeof id === "string" && !kept.has(id)),
        );
        newSelectedDatasets = results
          .map((item) => item.dataset?.id)
          .filter((id: string | undefined) => typeof id === "string");
        raiseNotice(dropNotice("proposal", leftOut.size), newSelectedDatasets);
        if (results.length > 0) {
          foundDatasetNames = results
            .map((item) => item.dataset?.name)
            .filter((name: string | undefined) => typeof name === "string");
          // Build a map of id -> name for sidebar fallback
          const namesMap: Record<string, string> = {};
          results.forEach((item) => {
            if (item.dataset?.id && item.dataset?.name) {
              namesMap[item.dataset.id] = item.dataset.name;
            }
          });
          setSelectedDatasetNamesMap(namesMap);
          onSelectedDatasetsChange(newSelectedDatasets);

          const userMessage: Message = {
            id: Date.now().toString(),
            type: "user",
            content: text,
            timestamp: new Date(),
          };

          const datasetProposal: Array<{ id: string; title: string }> = results
            .map((item) => ({
              id: item.dataset?.id,
              title: item.dataset?.name,
            }))
            .filter(
              (entry): entry is { id: string; title: string } =>
                typeof entry.id === "string" && typeof entry.title === "string",
            );

          const proposalMessage: Message = {
            id: `proposal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            type: "ai",
            content: datasetProposalPrompt(datasetProposal.length),
            timestamp: new Date(),
            sources: datasetProposal.length,
            relatedDatasetIds: datasetProposal.map((d) => d.id),
            datasetProposal,
          };

          if (conversationId) {
            setMessages((prev) => [...prev, userMessage, proposalMessage]);
          } else {
            setMessages([userMessage, proposalMessage]);
          }
          setInputValue("");
          setIsLoading(false);
          setIsGeneratingAIResponse(false);

          if (conversationIdFromPersist && !conversationId) {
            router.push(getNavigationUrl(`/chat/${conversationIdFromPersist}`));
          }
          return;
        } else {
          // The Gateway already added the question to an open conversation.
          if (conversationId) {
            setMessages((prev) => [
              ...prev,
              {
                id: Date.now().toString(),
                type: "user",
                content: text,
                timestamp: new Date(),
              },
            ]);
            setInputValue("");
          }
          setError("No datasets found for your query.");
          setIsLoading(false);
          setIsGeneratingAIResponse(false);
          return;
        }
      } else if (!conversationId) {
        // If datasets are selected and not already in a conversation, create a new conversation and then search
        // Show the working status while making API calls (new conversation with datasets path)
        setIsGeneratingAIResponse(true);

        if (!api.hasToken) {
          setError("No authentication token found. Please log in again.");
          setIsLoading(false);
          setIsGeneratingAIResponse(false);
          return;
        }
        // Step 1: Create conversation with datasets
        const persistPayload = {
          name: text,
          conversationDatasets: selectedDatasets.map((id) => ({
            datasetId: id,
          })),
        };
        const persistData = await api.persistConversationDeep(
          persistPayload,
          "?f=id&f=etag",
        );
        const conversationIdFromPersist = persistData.id;
        if (!conversationIdFromPersist) {
          setError("No conversation ID returned from server.");
          setIsLoading(false);
          setIsGeneratingAIResponse(false);
          return;
        }
        // Step 2: Call in-data-explore search with conversationId
        const payload = {
          conversationOptions: {
            conversationId: conversationIdFromPersist,
            autoCreateConversation: false,
          },
          project: {
            fields: ["question", "data", "status", "entries"],
          },
          query: text,
          resultCount: 100,
          datasetIds: selectedDatasets, // Add datasetIds for in-data-explore
        };
        const data = await api.searchInDataExplore(payload);
        let newSelectedDatasets = selectedDatasets;
        // Redirect to chat details page with conversationId
        if (conversationIdFromPersist) {
          router.push(getNavigationUrl(`/chat/${conversationIdFromPersist}`));
          return; // Prevent further state updates after redirect
        }
        if (Array.isArray(data.result)) {
          const results = data.result as CrossDatasetSearchResult[];
          newSelectedDatasets = results
            .map((item) => item.dataset?.id)
            .filter((id: string | undefined) => typeof id === "string");
          foundDatasetNames = results
            .map((item) => item.dataset?.name)
            .filter((name: string | undefined) => typeof name === "string");
          // Build a map of id -> name for sidebar fallback
          const namesMap: Record<string, string> = {};
          results.forEach((item) => {
            if (item.dataset?.id && item.dataset?.name) {
              namesMap[item.dataset.id] = item.dataset.name;
            }
          });
          setSelectedDatasetNamesMap(namesMap);
          onSelectedDatasetsChange(newSelectedDatasets);
          // Redirect to /chat/conversationId if present in response and not already in a conversation
          if (conversationIdFromPersist && !conversationId) {
            router.push(getNavigationUrl(`/chat/${conversationIdFromPersist}`));
          }
        } else {
          setError("No datasets found for your query.");
          setIsLoading(false);
          setIsGeneratingAIResponse(false);
          return;
        }
      }

      // Add user message
      const userMessage: Message = {
        id: Date.now().toString(),
        type: "user",
        content: text,
        timestamp: new Date(),
      };
      setMessages([userMessage]);

      // Show the working status while generating the AI response
      setIsGeneratingAIResponse(true);

      // If datasets were found via cross-dataset search, show a system message
      if (foundDatasetNames && foundDatasetNames.length > 0) {
        // Also update the names map for sidebar fallback
        const namesMap: Record<string, string> = {};
        newSelectedDatasets.forEach((id, idx) => {
          if (foundDatasetNames?.[idx]) {
            namesMap[id] = foundDatasetNames[idx];
          }
        });
        setSelectedDatasetNamesMap(namesMap);
        const datasetFoundMessage: Message = {
          id: (Date.now() + 1).toString(),
          type: "ai",
          content: `Based on your query we found the following datasets: ${foundDatasetNames.join(
            ", ",
          )}`,
          timestamp: new Date(),
          sources: foundDatasetNames.length,
        };
        setMessages((prev) => {
          const updated = [...prev, datasetFoundMessage];
          return updated;
        });
      }

      setInputValue("");
    } catch (err: unknown) {
      let message: string = ApiErrorMessage.UNEXPECTED_ERROR;
      if (err instanceof Error) message = err.message;
      else if (typeof err === "string") message = err;
      setError(message);
      setIsGeneratingAIResponse(false);
    } finally {
      setIsLoading(false);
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
    // In the box like a typed question: a failed submission keeps it there.
    setInputValue(initialHandoff.originalQuery);
    void sendMessage(initialHandoff.originalQuery);
  }, [initialHandoff, api.hasToken, conversationId]);

  const _handleBackToBrowse = () => {
    router.push(getNavigationUrl(APP_ROUTES.BROWSE));
  };

  const toggleSidebar = () => {
    // Panel animation
    if (!showSelectedPanel) {
      setShowSelectedPanel(true);
      setIsSourcesPanel(false); // Reset to regular selected datasets panel
      // Start panel off-screen, then animate in
      setIsPanelAnimating(true);
      setTimeout(() => setIsPanelAnimating(false), 50);
      // On tablets, request closing the sidebar when opening the right panel
      if (isTablet) {
        window.dispatchEvent(new CustomEvent("requestCloseSidebarForTablet"));
      }
    } else {
      // Animate panel closing
      setIsPanelClosing(true);
      setTimeout(() => {
        setShowSelectedPanel(false);
        setIsPanelClosing(false);
        setIsSourcesPanel(false);
      }, 500); // Match the CSS transition duration
    }
  };

  function handleClosePanel() {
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

  // An emptied selection must not come back from the address on reload:
  // drop the hand-over (?datasets= / ?selection=) and keep the rest (D12).
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const forgetHandedOverSelection = () => {
    if (!searchParams?.has("datasets") && !searchParams?.has("selection")) {
      return;
    }
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete("datasets");
    rest.delete("selection");
    const query = rest.toString();
    router.replace(
      getNavigationUrl(
        `${pathname ?? APP_ROUTES.CHAT}${query ? `?${query}` : ""}`,
      ),
    );
  };

  const handleDeselectAll = () => {
    onSelectedDatasetsChange([]);
    setSelectedCollection(null);
    forgetHandedOverSelection();
  };

  const handleRecommendationClick = (recommendation: string) => {
    setInputValue(recommendation);
    setTimeout(() => {
      chatInputRef.current?.setCursorToEnd();
    }, 0);
  };

  const handleDatasetProposalConfirm = async (proposalMessageId: string) => {
    const sortedMessages = [...messages].sort((a, b) => {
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
      setError("Missing original question for dataset confirmation.");
      return;
    }

    // The button answers from the chat selection as it is now (D13); the
    // proposal only offered a starting point.
    const datasetIds = [...selectedDatasets];

    if (!conversationId || datasetIds.length === 0) {
      setError("Conversation or dataset context is missing.");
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
      id: `sim-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: "user",
      content: previousUserQuestion,
      timestamp: new Date(),
      datasetIds,
    };

    setMessages((prev) => [...prev, simulatedUserMessage]);
    // Like a typed question: a later change to the selection warns.
    setPreviousDatasets(datasetIds);
    setShowDatasetChangeWarning(false);
    setIsLoading(true);
    setIsGeneratingAIResponse(true);
    setWorkingStep("in-dataset");
    setError(null);

    try {
      const payload = {
        conversationOptions: {
          conversationId,
          autoCreateConversation: false,
        },
        project: {
          fields: ["question", "data", "status", "entries"],
        },
        query: previousUserQuestion,
        resultCount: 100,
        datasetIds,
      };

      await saveBeforeAsking(conversationId, datasetIds);
      const apiResponse = await api.searchInDataExplore(payload);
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
    } catch (err: unknown) {
      let message: string = ApiErrorMessage.UNEXPECTED_ERROR;
      if (err instanceof Error) message = err.message;
      else if (typeof err === "string") message = err;
      setError(message);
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

  // With nothing selected, the proposal button puts its datasets back,
  // named, without answering (D13). They were filtered for search already.
  const handleDatasetProposalReselect = (proposalMessageId: string) => {
    const proposal = messages.find(
      (m) => m.id === proposalMessageId,
    )?.datasetProposal;
    if (!proposal || proposal.length === 0) return;
    setSelectedCollection(null);
    setSelectedDatasetNamesMap(
      Object.fromEntries(proposal.map((d) => [d.id, d.title])),
    );
    onSelectedDatasetsChange(proposal.map((d) => d.id));
    openSelectionPanel();
  };

  const handleRemoveSelectedDataset = (id: string) => {
    const newSelectedDatasets = selectedDatasets.filter(
      (datasetId) => datasetId !== id,
    );
    onSelectedDatasetsChange(newSelectedDatasets);

    // If all datasets are removed, clear the collection and the
    // hand-over in the address
    if (newSelectedDatasets.length === 0) {
      setSelectedCollection(null);
      forgetHandedOverSelection();
    }
  };

  // A proposal chip selects or deselects its dataset (D16).
  const handleDatasetProposalToggle = (id: string, title: string) => {
    if (selectedDatasets.includes(id)) {
      handleRemoveSelectedDataset(id);
      return;
    }
    setSelectedDatasetNamesMap((prev) => ({ ...prev, [id]: title }));
    onSelectedDatasetsChange([...selectedDatasets, id]);
  };

  const fetchRecommendationsForMessage = async (
    targetConversationId: string | null,
    messageId: string,
    currentQuery: string,
  ) => {
    try {
      setMessages((prev) => {
        const messageIndex = prev.findIndex((msg) => msg.id === messageId);
        if (messageIndex === -1) {
          return prev;
        }
        const updated = [...prev];
        updated[messageIndex] = {
          ...updated[messageIndex],
          recommendationsLoading: true,
        };
        return updated;
      });

      if (!api.hasToken) return;

      const recommendationsResponse = await api.getRecommendNextQueries(
        currentQuery,
        targetConversationId ?? undefined,
      );

      const recommendations = extractRecommendations(
        recommendationsResponse,
        UI_CONSTANTS.CHAT_RECOMMENDATIONS_LIMIT,
      );

      // Only Gateway suggestions are shown; none is better than made-up ones.
      const resolvedRecommendations = recommendations;

      setMessages((prev) => {
        const messageIndex = prev.findIndex((msg) => msg.id === messageId);
        if (messageIndex === -1) {
          setTimeout(() => {
            setMessages((current) => {
              const idx = current.findIndex((msg) => msg.id === messageId);
              if (idx !== -1) {
                const updated = [...current];
                updated[idx] = {
                  ...updated[idx],
                  recommendations: resolvedRecommendations,
                  recommendationsLoading: false,
                };
                return updated;
              }
              return current;
            });
          }, 500);
          return prev;
        }

        const updated = [...prev];
        updated[messageIndex] = {
          ...updated[messageIndex],
          recommendations: resolvedRecommendations,
          recommendationsLoading: false,
        };
        return updated;
      });
    } catch (_error) {
      setMessages((prev) => {
        const messageIndex = prev.findIndex((msg) => msg.id === messageId);
        if (messageIndex === -1) {
          return prev;
        }
        const updated = [...prev];
        updated[messageIndex] = {
          ...updated[messageIndex],
          recommendations: [],
          recommendationsLoading: false,
        };
        return updated;
      });
    }
  };

  // Helper: Only disable input when loading or generating AI response
  const isInputDisabled =
    isLoading ||
    isGeneratingAIResponse ||
    isSelectionLoading ||
    isCollectionLoading;
  // The working status is the waiting indicator; the input only shows its own while none is up
  const isInputSending = isLoading && !isGeneratingAIResponse;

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
              {isMessagesLoading ? (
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
          <div className="flex items-center justify-end mx-auto p-4 sm:p-8 h-10">
            {/* Sidebar toggle button */}
            {!showSelectedPanel && (
              <Button
                variant="outline"
                size="md"
                onClick={toggleSidebar}
                className="flex items-center gap-2 transition-all duration-200"
              >
                <Database className="w-4 h-4 text-icon" />
                {selectedDatasets.length} Selected
              </Button>
            )}
          </div>
        </div>

        {/* Messages Area - Scrollable with padding for fixed input */}
        <div
          className={`flex-1 bg-white ${showDatasetChangeWarning ? "pb-55 md:pb-40" : "pb-35 md:pb-40"}`}
        >
          {isMessagesLoading ? (
            <ChatMessagesSkeleton />
          ) : (
            (messages.length > 0 || isGeneratingAIResponse) && (
              <div
                className={`${messages.length === 0 && isGeneratingAIResponse ? "min-h-[200px]" : "min-h-0"}`}
                ref={messagesEndRef}
              >
                <ChatMessages
                  messages={messages}
                  isMessagesLoading={isMessagesLoading}
                  pendingStep={isGeneratingAIResponse ? workingStep : undefined}
                  messagesEndRef={messagesEndRef}
                  onSourcesClick={handleSourcesClick}
                  onRecommendationClick={handleRecommendationClick}
                  onDatasetProposalConfirm={handleDatasetProposalConfirm}
                  onDatasetProposalReselect={handleDatasetProposalReselect}
                  onDatasetProposalToggle={handleDatasetProposalToggle}
                  selectedDatasetIds={selectedDatasets}
                  isRequestPending={isInputDisabled}
                  showSelectedPanel={showSelectedPanel}
                />
              </div>
            )
          )}
        </div>
      </div>

      {/* Centered ChatInitialView for default state */}
      {!conversationId &&
        messages.length === 0 &&
        !isMessagesLoading &&
        !isGeneratingAIResponse && (
          <div
            className={`fixed inset-0 flex flex-col items-center justify-center z-10 pointer-events-none transition-all duration-500 ease-out ${showSelectedPanel ? "sm:pr-[404px]" : "pr-4 sm:pr-6"}`}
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
                collections={{
                  apiCollections,
                  collections: [],
                  extraCollections,
                  isLoading: isLoadingApiCollections,
                }}
                selectedCollection={selectedCollection}
                onSelectCollection={handleSelectCollection}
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
              collections={{
                apiCollections,
                collections: [],
                extraCollections,
                isLoading: isLoadingApiCollections,
              }}
              selectedCollection={selectedCollection}
              onSelectCollection={handleSelectCollection}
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
              onDeselectAll={isSourcesPanel ? undefined : handleDeselectAll}
              onClose={handleClosePanel}
              selectedDatasetNamesMap={{
                ...selectedDatasetNames,
                ...selectedDatasetNamesMap,
              }}
              hideRemoveDataset={hideCollectionActions || isSourcesPanel}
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
        onSelectedDatasetsChange={onSelectedDatasetsChange}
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
