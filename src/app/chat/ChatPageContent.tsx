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
import { loadGlobalPermissionsOrThrow } from "@/lib/chatSelection/globalPermissions";
import { dropNotice, REOPEN_FAILED_NOTICE } from "@/lib/chatSelection/resolve";
import {
  hideUncheckedStoredResults,
  keepSearchableStoredResults,
  reopenedSelection,
} from "@/lib/chatSelection/stored";
import { firstTurns } from "@/lib/firstTurns";
import { ownCopy, type ShownError } from "@/lib/gatewayError";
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
            headline?: string;
          };
        }>;
    version: string;
  };
  createdAt: string;
  hasUncheckedResults?: boolean;
}

const CHAT_TURN_KINDS = [0, 1, 2, 3];

const READ_FAILED =
  "We couldn't load this conversation. Reload the page to try again.";

interface HistoryPage {
  conversationId: string | null;
  items: ConversationMessage[];
  hasLaterMessages: boolean;
}

interface ReopenedSelectionState {
  conversationId: string;
  outcome: "applied" | "failed" | "forced";
  searchable: ReadonlySet<string> | "unchecked" | null;
  notice?: { text: string; selection: string };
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
  const routeConversationId = params?.conversationId as string | undefined;
  const searchParams = useSearchParams();
  const [firstTurn] = useState(() =>
    routeConversationId ? firstTurns.peek(routeConversationId) : undefined,
  );
  useEffect(() => firstTurns.clear(), []);
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>(
    forcedDatasetIds ?? firstTurn?.datasetIds ?? [],
  );
  const api = useApi();
  const [isMounted, setIsMounted] = useState(false);
  const [historyPage, setHistoryPage] = useState<HistoryPage>();
  const [historyError, setHistoryError] = useState<ShownError>();
  const [conversationId, setConversationId] = useState<string | null>(
    routeConversationId ?? null,
  );
  const [initialCollectionId, setInitialCollectionId] = useState<string | null>(
    null,
  );
  const isInitializedRef = useRef(false);
  const lastConversationIdRef = useRef<string | null>(null);
  // A Home question handoff (UI #352) applies only to a new general chat.
  // `peek` is pure; `Chat` consumes the handoff when it submits.
  const [initialHandoff] = useState(() => {
    const id = searchParams?.get("handoff");
    if (!id || routeConversationId || forcedDatasetIds) return undefined;
    const handoff = handoffStore.peek(id);
    return handoff?.intent === "question"
      ? { id, originalQuery: handoff.originalQuery }
      : undefined;
  });

  const [reopened, setReopened] = useState<ReopenedSelectionState>();
  const reopenedRef = useRef(reopened);
  reopenedRef.current = reopened;
  const settleReopened = (next: ReopenedSelectionState) => {
    reopenedRef.current = next;
    setReopened(next);
  };
  const isApplied = (id: string) =>
    reopenedRef.current?.conversationId === id &&
    reopenedRef.current.outcome === "applied";
  const isReopening =
    !forcedDatasetIds &&
    routeConversationId !== undefined &&
    reopened?.conversationId !== routeConversationId;
  const shownReopenedNotice =
    reopened?.conversationId === conversationId &&
    reopened.notice?.selection === selectedDatasets.join()
      ? reopened.notice.text
      : undefined;

  const handover = useHandedOverSelection(searchParams, {
    enabled: !forcedDatasetIds && !routeConversationId,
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

    const id = routeConversationId;
    const lastConversationId = sessionStorage.getItem("lastConversationId");
    const isTransitioningFromConversation = lastConversationId !== null && !id;

    if (id && id !== lastConversationIdRef.current) {
      sessionStorage.setItem("lastConversationId", id);
      setConversationId(id);
      lastConversationIdRef.current = id;
      isInitializedRef.current = true;

      const isCurrent = () => lastConversationIdRef.current === id;
      const fetchHistory = async () => {
        const queryParams =
          "?f=id&f=isActive&f=name&f=user.id&f=user.name&f=datasets.dataset.id&f=datasets.dataset.code&f=messages.kind&f=messages.data&f=messages.createdAt";
        const data = await api.getConversation(id, queryParams);
        if (!isCurrent()) return;

        let datasetIds: string[] = [];
        if (data.datasets && Array.isArray(data.datasets)) {
          datasetIds = (data.datasets as ConversationDataset[])
            .map((d) => d.dataset?.id)
            .filter((id: string | undefined) => typeof id === "string");
        }

        if (forcedDatasetIds) {
          settleReopened({
            conversationId: id,
            outcome: "forced",
            searchable: null,
          });
          setSelectedDatasets(forcedDatasetIds);
          return;
        }
        const askedDatasetIds =
          firstTurn?.conversationId === id ? firstTurn.datasetIds : null;
        const selection = await reopenedSelection(
          api,
          {
            tab:
              readConversationSelection(id, api.sessionPrincipalId) ??
              askedDatasetIds,
            saved: datasetIds,
            messages: Array.isArray(data.messages) ? data.messages : [],
          },
          await loadGlobalPermissionsOrThrow(api, api.sessionPrincipalId),
        );
        if (!isCurrent()) return;
        const text = dropNotice("reopened", selection.dropped);
        settleReopened({
          conversationId: id,
          outcome: "applied",
          searchable: new Set(selection.searchable),
          notice: text ? { text, selection: selection.ids.join() } : undefined,
        });
        setSelectedDatasets(selection.ids);
        if (askedDatasetIds) {
          storeConversationSelection(id, api.sessionPrincipalId, selection.ids);
        }
      };
      fetchHistory().catch(() => {
        if (!isCurrent()) return;
        logWarn("Conversation selection could not be loaded");
        settleReopened({
          conversationId: id,
          outcome: "failed",
          searchable: "unchecked",
          notice: forcedDatasetIds
            ? undefined
            : { text: REOPEN_FAILED_NOTICE, selection: "" },
        });
        setSelectedDatasets(forcedDatasetIds ?? []);
      });
    } else if (!id && conversationId !== null) {
      setConversationId(null);
      setHistoryPage({
        conversationId: null,
        items: [],
        hasLaterMessages: false,
      });
      lastConversationIdRef.current = null;
      isInitializedRef.current = true;

      if (isTransitioningFromConversation) {
        setSelectedDatasets(forcedDatasetIds ?? []);
        sessionStorage.removeItem("lastConversationId");
      }
    } else if (!id && !isInitializedRef.current) {
      isInitializedRef.current = true;
    }
  }, [isMounted, routeConversationId, api.hasToken, forcedDatasetIds]);

  useEffect(() => {
    const id = routeConversationId;
    if (
      (id && id !== lastConversationIdRef.current) ||
      (!id && lastConversationIdRef.current !== null)
    ) {
      isInitializedRef.current = false;
    }
  }, [routeConversationId]);

  useEffect(() => {
    setHistoryError(undefined);
    if (!conversationId) return;
    let isCurrent = true;
    setHistoryPage(undefined);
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
        kinds: CHAT_TURN_KINDS,
        page: { Offset: 0, Size: 100 },
        Order: { Items: ["+createdAt", "+kind"] },
        Metadata: { CountAll: true },
      };
      const data = await api.queryMessages(payload);
      if (!isCurrent) return;
      const items = Array.isArray(data.items) ? data.items : [];
      setHistoryPage({
        conversationId,
        items,
        hasLaterMessages:
          Number.isInteger(data.count) && data.count > items.length,
      });
    };
    fetchMessages().catch((error: unknown) => {
      if (!isCurrent) return;
      logWarn("Conversation messages could not be loaded");
      setHistoryError(ownCopy(error, READ_FAILED));
    });
    return () => {
      isCurrent = false;
    };
  }, [conversationId, api.hasToken]);

  const historyMessages = useMemo(() => {
    if (historyPage?.conversationId !== conversationId) return undefined;
    if (!conversationId) return historyPage.items;
    if (reopened?.conversationId !== conversationId) return undefined;
    return reopened.searchable === "unchecked"
      ? hideUncheckedStoredResults(historyPage.items)
      : keepSearchableStoredResults(historyPage.items, reopened.searchable);
  }, [historyPage, conversationId, reopened]);

  const firstTurnNotice =
    firstTurn?.conversationId === conversationId &&
    firstTurn?.datasetIds.join() === selectedDatasets.join()
      ? firstTurn.notice
      : undefined;

  const chat = (
    <Chat
      key={conversationId ?? "new"}
      selectedDatasets={selectedDatasets}
      selectedDatasetNames={handover.names}
      selectionNotice={
        handover.notice ?? shownReopenedNotice ?? firstTurnNotice
      }
      followSelection={handover.follow}
      isSelectionLoading={handover.isLoading || isReopening}
      onSelectedDatasetsChange={(datasets) => {
        if (forcedDatasetIds) {
          setSelectedDatasets(forcedDatasetIds);
          return;
        }
        const changed = datasets.join() !== selectedDatasets.join();
        setSelectedDatasets(datasets);
        if (!conversationId) return;
        const current = reopenedRef.current;
        if (
          changed &&
          current?.conversationId === conversationId &&
          current.outcome === "failed"
        ) {
          settleReopened({ ...current, outcome: "applied", notice: undefined });
        }
        if (isApplied(conversationId)) {
          storeConversationSelection(
            conversationId,
            api.sessionPrincipalId,
            datasets,
          );
        }
      }}
      conversationId={conversationId}
      firstTurn={
        firstTurn?.conversationId === conversationId
          ? firstTurn?.messages
          : undefined
      }
      initialMessages={historyMessages}
      historyError={historyError}
      hasLaterMessages={historyPage?.hasLaterMessages}
      showConversationName={showConversationName}
      hideCollectionActions={hideCollectionActions}
      initialCollectionId={initialCollectionId}
      initialHandoff={initialHandoff}
      saveSelection={
        forcedDatasetIds
          ? undefined
          : (id, datasetIds) =>
              isApplied(id) || !conversationId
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
