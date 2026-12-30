import { datasetProposalPrompt } from "@ui/chat/DatasetProposalBlock";
import type { useApi } from "@/hooks/useApi";
import { ApiErrorMessage } from "@/lib/apiErrors";
import { loadGlobalPermissions } from "@/lib/chatSelection/globalPermissions";
import { canChatWithDataset } from "@/lib/chatSelection/permission";
import { dropNotice } from "@/lib/chatSelection/resolve";
import {
  DATASETS_UNAVAILABLE,
  NO_DATASETS_MATCHED,
  parseSearchInDataExploreResponse,
  temporaryMessageId,
} from "@/lib/messageUtils";
import { toProposedDatasets } from "@/lib/proposedDataset";
import type { Message } from "@/types/chat";

type Api = ReturnType<typeof useApi>;

export interface ChatReply {
  reply: Message;
  datasetIds: string[];
  notice?: string;
}

interface CrossDatasetSearchResult {
  dataset?: {
    id: string;
    code?: string;
    name: string;
    headline?: string;
    permissions?: string[];
  };
}

export async function createConversation(
  api: Pick<Api, "persistConversation" | "persistConversationDeep">,
  name: string,
  datasetIds: string[],
): Promise<string> {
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
  return id;
}

export async function findDatasets(
  api: Pick<
    Api,
    "searchCrossDataset" | "getPrincipalPermissions" | "sessionPrincipalId"
  >,
  conversationId: string,
  query: string,
): Promise<ChatReply> {
  const [data, globalPermissions] = await Promise.all([
    api.searchCrossDataset({
      conversationOptions: { conversationId, autoCreateConversation: false },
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
  const found: CrossDatasetSearchResult[] = Array.isArray(data.result)
    ? data.result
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
  const notice = dropNotice("proposal", leftOut.size);
  const proposal = toProposedDatasets(results.map((item) => item.dataset));

  if (proposal.length === 0) {
    return {
      reply: {
        id: temporaryMessageId("no-datasets"),
        type: "ai",
        content:
          found.length > 0 && results.length === 0
            ? DATASETS_UNAVAILABLE
            : NO_DATASETS_MATCHED,
        timestamp: new Date(),
      },
      datasetIds: [],
      notice,
    };
  }
  const datasetIds = proposal.map((dataset) => dataset.id);
  return {
    reply: {
      id: temporaryMessageId("proposal"),
      type: "ai",
      content: datasetProposalPrompt(proposal.length),
      timestamp: new Date(),
      sources: proposal.length,
      relatedDatasetIds: datasetIds,
      datasetProposal: proposal,
    },
    datasetIds,
    notice,
  };
}

export async function answerFromDatasets(
  api: Pick<Api, "searchInDataExplore">,
  conversationId: string,
  query: string,
  datasetIds: string[],
): Promise<ChatReply> {
  const response = await api.searchInDataExplore({
    conversationOptions: { conversationId, autoCreateConversation: false },
    project: { fields: ["question", "data", "status", "entries"] },
    query,
    resultCount: 100,
    datasetIds,
  });
  const reply = parseSearchInDataExploreResponse(response, datasetIds);
  if (!reply) throw new Error(ApiErrorMessage.SEARCH_IN_DATA_FAILED);
  return { reply, datasetIds };
}
