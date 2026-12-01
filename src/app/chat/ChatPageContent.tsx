"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Chat from "@/components/Chat";
import DashboardLayout from "@/components/DashboardLayout";
import ProtectedPage from "@/components/ProtectedPage";
import { useApi } from "@/hooks/useApi";
import { readChatSelection } from "@/lib/chatSelection/handover";
import {
  droppedDatasetsNotice,
  HANDOVER_DATASET_FIELDS,
  HANDOVER_FAILED_NOTICE,
  type HandoverDataset,
  resolveHandover,
} from "@/lib/chatSelection/permission";
import { GatewayError, withReference } from "@/lib/gatewayError";
import { handoffStore } from "@/lib/intentRouting/handoffStore";
import { logError, logWarn } from "@/lib/logger";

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
      | Array<{ dataset?: { id?: string; code?: string; name?: string } }>;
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
  const [handoverNames, setHandoverNames] = useState<Record<string, string>>(
    {},
  );
  const [selectionNotice, setSelectionNotice] = useState<string>();
  const api = useApi();
  // useApi returns a new object on every render; keep the latest without
  // making it an effect dependency.
  const apiRef = useRef(api);
  apiRef.current = api;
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

  // A selection handed over from a dataset list (`?datasets=` / `?selection=`)
  // applies only to a new chat without pinned datasets. It is selected only
  // after the Gateway confirms which of the datasets the user may search, so
  // IDs never flash in the panel and then disappear.
  const handoverKey =
    forcedDatasetIds || params?.conversationId
      ? ""
      : readChatSelection(searchParams).join(",");

  // Going from a hand-over address to plain `/chat` (sidebar "new chat") may
  // reuse this mounted component, so the hand-over is undone, not kept.
  const hadHandoverRef = useRef(false);

  useEffect(() => {
    if (!handoverKey) {
      if (hadHandoverRef.current) {
        hadHandoverRef.current = false;
        setSelectedDatasets([]);
        setHandoverNames({});
        setSelectionNotice(undefined);
      }
      return;
    }
    if (!api.hasToken) return;
    hadHandoverRef.current = true;
    const ids = handoverKey.split(",");
    let cancelled = false;
    apiRef.current
      .queryDatasets({
        project: { fields: [...HANDOVER_DATASET_FIELDS] },
        ids,
        page: { Offset: 0, Size: ids.length },
        // The Gateway refuses paging without ordering; resolveHandover keeps
        // the handed-over order regardless.
        Order: { Items: ["+code"] },
      })
      .then((data: { items?: HandoverDataset[] }) => {
        if (cancelled) return;
        const resolved = resolveHandover(ids, data.items ?? []);
        setHandoverNames(resolved.names);
        setSelectedDatasets(resolved.ids);
        setSelectionNotice(
          resolved.dropped > 0
            ? droppedDatasetsNotice(resolved.dropped)
            : undefined,
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        logWarn("Handed-over datasets could not be loaded", {
          count: ids.length,
        });
        setSelectedDatasets([]);
        setSelectionNotice(
          withReference(
            HANDOVER_FAILED_NOTICE,
            err instanceof GatewayError ? err.correlationId : null,
          ),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [handoverKey, api.hasToken]);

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

        if (Array.isArray(data.messages)) {
          (data.messages as ConversationMessage[]).forEach((msg) => {
            if (msg.data && Array.isArray(msg.data.payload)) {
              (msg.data.payload as unknown[]).forEach((item) => {
                if (
                  typeof item === "object" &&
                  item !== null &&
                  "dataset" in item &&
                  (item as { dataset?: { id?: string } }).dataset?.id &&
                  !datasetIds.includes(
                    (item as { dataset: { id: string } }).dataset.id,
                  )
                ) {
                  datasetIds.push(
                    (item as { dataset: { id: string } }).dataset.id,
                  );
                }
              });
            }
          });
        }
        setSelectedDatasets(forcedDatasetIds ?? datasetIds);
      };
      fetchHistory();
    } else if (!id && conversationId !== null) {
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

  const chat = (
    <Chat
      selectedDatasets={selectedDatasets}
      selectedDatasetNames={handoverNames}
      selectionNotice={selectionNotice}
      onSelectedDatasetsChange={(datasets) => {
        setSelectedDatasets(forcedDatasetIds ?? datasets);
      }}
      conversationId={conversationId}
      initialMessages={chatInitialMessages ?? undefined}
      showConversationName={showConversationName}
      hideCollectionActions={hideCollectionActions}
      initialCollectionId={initialCollectionId}
      initialHandoff={initialHandoff}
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
