"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import Chat from "@/components/Chat";
import DashboardLayout from "@/components/DashboardLayout";
import ProtectedPage from "@/components/ProtectedPage";
import { useApi } from "@/hooks/useApi";
import { useHandedOverSelection } from "@/hooks/useHandedOverSelection";
import {
  readConversationSelection,
  saveConversationSelection,
  storeConversationSelection,
} from "@/lib/chatSelection/conversationSelection";
import { loadGlobalPermissions } from "@/lib/chatSelection/globalPermissions";
import { dropNotice } from "@/lib/chatSelection/resolve";
import {
  keepSearchableStoredResults,
  reopenedSelection,
} from "@/lib/chatSelection/stored";
import { handoffStore } from "@/lib/intentRouting/handoffStore";
import { logWarn } from "@/lib/logger";

interface ConversationDataset {
  dataset: {
    id: string;
    code: string;
    name: string;
  };
}

export interface ConversationMessage {
  id: string;
  conversation?: { id: string };
  kind: number;
  data: {
    kind: number;
    payload:
      | {
          query?: string;
          question?: string;
          entries?: Array<{
            result?: {
              table?: {
                columns: Array<{ columnNumber: number; name: string }>;
                rows: Array<{
                  rowNumber: number;
                  cells: Array<{ column: string; value: string | number }>;
                }>;
              };
            };
          }>;
        }
      | Array<{
          dataset?: {
            id?: string;
            code?: string;
            name?: string;
          };
        }>;
    version: string;
  };
  createdAt: string;
}

export interface ChatPageContentProps {
  showConversationName?: boolean;
  hideCollectionActions?: boolean;
  withLayout?: boolean;
  forcedCollectionId?: string | null;
  forcedDatasetIds?: string[];
}

export function ChatPageContent({
  showConversationName,
  hideCollectionActions,
  withLayout = true,
  forcedCollectionId,
  forcedDatasetIds,
}: ChatPageContentProps) {
  const params = useParams();
  const searchParams = useSearchParams();
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>(
    forcedDatasetIds ?? [],
  );
  const api = useApi();
  const [isMounted, setIsMounted] = useState(false);
  const [chatInitialMessages, setChatInitialMessages] = useState<
    ConversationMessage[] | undefined
  >(undefined);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [initialCollectionId, setInitialCollectionId] = useState<string | null>(
    null,
  );
  const isInitializedRef = useRef(false);
  const lastConversationIdRef = useRef<string | null>(null);
  const appliedSelectionRef = useRef<string | null>(null);
  // A Home question handoff (UI #352) applies only to a new general chat.
  // `peek` is pure; `Chat` consumes the handoff when it submits.
  const [initialHandoff] = useState(() => {
    const id = searchParams?.get("handoff");
    if (!id || params?.conversationId || forcedDatasetIds) return undefined;
    const handoff = handoffStore.peek(id);
    return handoff?.intent === "question"
      ? { id, originalQuery: handoff.originalQuery }
      : undefined;
  });

  const [reopenedNotice, setReopenedNotice] = useState<{
    text: string;
    selection: string;
  }>();
  const shownReopenedNotice =
    reopenedNotice?.selection === selectedDatasets.join()
      ? reopenedNotice.text
      : undefined;

  const [searchableStored, setSearchableStored] = useState<{
    conversationId: string;
    ids: ReadonlySet<string> | null;
  }>();
  // The reopened conversation whose selection is settled (checked or failed).
  const [settledConversationId, setSettledConversationId] = useState<
    string | null
  >(null);
  const routeConversationId = params?.conversationId as string | undefined;
  const isReopening =
    !forcedDatasetIds &&
    routeConversationId !== undefined &&
    settledConversationId !== routeConversationId;

  const handover = useHandedOverSelection(searchParams, {
    enabled: !forcedDatasetIds && !params?.conversationId,
    selected: selectedDatasets,
    onSelect: setSelectedDatasets,
  });

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (forcedCollectionId !== undefined) {
      setInitialCollectionId(forcedCollectionId);
      return;
    }
    const collectionId = searchParams?.get("collection");
    if (collectionId !== initialCollectionId) {
      setInitialCollectionId(collectionId);
    }
  }, [searchParams, initialCollectionId, forcedCollectionId]);

  useEffect(() => {
    if (!isMounted || !api.hasToken) return;

    const id = params?.conversationId as string | undefined;
    const lastConversationId = sessionStorage.getItem("lastConversationId");
    const isTransitioningFromConversation = lastConversationId !== null && !id;

    if (id && id !== conversationId) {
      appliedSelectionRef.current = null;
      sessionStorage.setItem("lastConversationId", id);
      setConversationId(id);
      lastConversationIdRef.current = id;
      isInitializedRef.current = true;

      const fetchHistory = async () => {
        const queryParams =
          "?f=id&f=isActive&f=name&f=user.id&f=user.name&f=datasets.dataset.id&f=datasets.dataset.code&f=messages.kind&f=messages.data&f=messages.createdAt";
        const data = await api.getConversation(id, queryParams);

        let datasetIds: string[] = [];
        if (data.datasets && Array.isArray(data.datasets)) {
          datasetIds = (data.datasets as ConversationDataset[])
            .map((d) => d.dataset?.id)
            .filter((id: string | undefined) => typeof id === "string");
        }

        if (forcedDatasetIds) {
          setSearchableStored({ conversationId: id, ids: null });
          setSelectedDatasets(forcedDatasetIds);
          return;
        }
        const reopened = await reopenedSelection(
          api,
          {
            tab: readConversationSelection(id, api.sessionPrincipalId),
            saved: datasetIds,
            messages: Array.isArray(data.messages) ? data.messages : [],
          },
          await loadGlobalPermissions(api, api.sessionPrincipalId),
        );
        const text = dropNotice("reopened", reopened.dropped);
        setReopenedNotice(
          text ? { text, selection: reopened.ids.join() } : undefined,
        );
        setSearchableStored({
          conversationId: id,
          ids: new Set(reopened.searchable),
        });
        setSelectedDatasets(reopened.ids);
        appliedSelectionRef.current = id;
        setSettledConversationId(id);
      };
      fetchHistory().catch(() => {
        logWarn("Conversation could not be read");
        setSearchableStored({ conversationId: id, ids: new Set() });
        setSelectedDatasets(forcedDatasetIds ?? []);
        setSettledConversationId(id);
      });
    } else if (!id && conversationId !== null) {
      appliedSelectionRef.current = null;
      setConversationId(null);
      setChatInitialMessages([]);
      lastConversationIdRef.current = null;
      isInitializedRef.current = true;

      if (isTransitioningFromConversation) {
        setSelectedDatasets(forcedDatasetIds ?? []);
        sessionStorage.removeItem("lastConversationId");
      }
    } else if (!id && !isInitializedRef.current) {
      isInitializedRef.current = true;
    }
  }, [isMounted, params, api.hasToken, forcedDatasetIds]);

  useEffect(() => {
    const id = params?.conversationId as string | undefined;
    if (
      (id && id !== lastConversationIdRef.current) ||
      (!id && lastConversationIdRef.current !== null)
    ) {
      isInitializedRef.current = false;
    }
  }, [params?.conversationId]);

  useEffect(() => {
    if (!conversationId) return;
    setChatInitialMessages(undefined);
    const fetchMessages = async () => {
      if (!api.hasToken) return;
      const payload = {
        project: {
          fields: [
            "id",
            "kind",
            "data",
            "createdAt",
            "conversation.id",
            "conversation.name",
          ],
        },
        conversationIds: [conversationId],
        page: { Offset: 0, Size: 100 },
        Order: { Items: ["+createdAt"] },
        Metadata: { CountAll: true },
      };
      const data = await api.queryMessages(payload);
      if (Array.isArray(data.items)) {
        setChatInitialMessages(data.items);
      } else {
        setChatInitialMessages([]);
      }
    };
    fetchMessages();
  }, [conversationId, api.hasToken]);

  const historyMessages = useMemo(() => {
    if (!chatInitialMessages || !conversationId) return chatInitialMessages;
    if (searchableStored?.conversationId !== conversationId) return undefined;
    return keepSearchableStoredResults(
      chatInitialMessages,
      searchableStored.ids,
    );
  }, [chatInitialMessages, conversationId, searchableStored]);

  const chat = (
    <Chat
      selectedDatasets={selectedDatasets}
      selectedDatasetNames={handover.names}
      selectionNotice={handover.notice ?? shownReopenedNotice}
      isSelectionLoading={handover.isLoading || isReopening}
      onSelectedDatasetsChange={(datasets) => {
        if (forcedDatasetIds) {
          setSelectedDatasets(forcedDatasetIds);
          return;
        }
        setSelectedDatasets(datasets);
        if (conversationId && appliedSelectionRef.current === conversationId) {
          storeConversationSelection(
            conversationId,
            api.sessionPrincipalId,
            datasets,
          );
        }
      }}
      conversationId={conversationId}
      initialMessages={historyMessages ?? undefined}
      showConversationName={showConversationName}
      hideCollectionActions={hideCollectionActions}
      initialCollectionId={initialCollectionId}
      initialHandoff={initialHandoff}
      saveSelection={
        forcedDatasetIds
          ? undefined
          : (id, datasetIds) =>
              appliedSelectionRef.current === id
                ? saveConversationSelection(api, id, datasetIds)
                : Promise.resolve(false)
      }
    />
  );

  if (!withLayout) {
    return <ProtectedPage>{chat}</ProtectedPage>;
  }

  return (
    <ProtectedPage>
      <DashboardLayout>{chat}</DashboardLayout>
    </ProtectedPage>
  );
}
