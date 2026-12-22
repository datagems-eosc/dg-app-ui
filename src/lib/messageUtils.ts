import type { ConversationMessage } from "@/app/chat/page";
import type { ReadAnswer } from "@/lib/answerParts/parts";
import {
  type AnswerEntry,
  isFailedStatus,
  readAnswer,
} from "@/lib/answerParts/readAnswer";
import {
  type Execution,
  isIncomplete,
  loggedTypes,
  readExecution,
} from "@/lib/answerParts/readExecution";
import { ApiErrorMessage } from "@/lib/apiErrors";
import { logWarn } from "@/lib/logger";
import { toProposedDatasets } from "@/lib/proposedDataset";
import type { Message, ProposedDataset } from "@/types/chat";

/** A failed answer shows only the cannot-answer copy: no SQL, table or map. */
const failedAnswerMessage = (
  id: string,
  timestamp: Message["timestamp"],
  datasetIds: string[],
): Message => ({
  id,
  type: "ai",
  content: ApiErrorMessage.ANSWER_FAILED,
  timestamp,
  sources: datasetIds.length,
  relatedDatasetIds: datasetIds,
});

type Coordinates = Pick<Message, "latitude" | "longitude">;

interface AnswerPayload {
  status?: unknown;
  data?: { InputParams?: unknown };
  entries?: unknown;
  execution?: Execution | null;
}

function typedExecution(payload: AnswerPayload): Execution | null {
  const { execution } = payload;
  return Array.isArray(execution?.outputs) || Array.isArray(execution?.errors)
    ? (execution as Execution)
    : null;
}

function readPayload(
  payload: AnswerPayload,
  askedDatasetIds: string[],
): ReadAnswer {
  const execution = typedExecution(payload);
  return execution
    ? readExecution(execution, askedDatasetIds)
    : readAnswer(payload, askedDatasetIds);
}

function answerMessage(
  id: string,
  timestamp: Message["timestamp"],
  answer: ReadAnswer,
  askedDatasetIds: string[],
  coordinates: Coordinates,
): Message {
  const { parts, hasMissingPart, sourceIds } = answer;
  if (parts.length === 0) {
    return failedAnswerMessage(id, timestamp, askedDatasetIds);
  }
  const hasTable = parts.some((part) => part.type === "table");
  return {
    id,
    type: "ai",
    content: "",
    timestamp,
    parts,
    hasMissingPart,
    sources: sourceIds.length,
    relatedDatasetIds: sourceIds,
    ...(hasTable && coordinates),
  };
}

const numberOrUndefined = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined;

function savedCoordinates(payload: AnswerPayload): Coordinates {
  const params = payload.data?.InputParams;
  if (!Array.isArray(params)) return {};
  const param = params.find(
    (item) =>
      item && typeof item === "object" && "lat" in item && "lon" in item,
  );
  return {
    latitude: numberOrUndefined(param?.lat),
    longitude: numberOrUndefined(param?.lon),
  };
}

function newCoordinates(payload: AnswerPayload): Coordinates {
  const params = payload.data?.InputParams;
  const param = Array.isArray(params) ? params[0] : undefined;
  if (!param?.lat || !param?.lon) return {};
  return {
    latitude: numberOrUndefined(param.lat),
    longitude: numberOrUndefined(param.lon),
  };
}

const entryKinds = (entries: unknown): number[] =>
  (Array.isArray(entries) ? entries : [])
    .map((entry: AnswerEntry | null) => entry?.result?.kind)
    .filter((kind) => typeof kind === "number");

function logNewAnswer(payload: AnswerPayload, answer: ReadAnswer): void {
  const { parts, hasMissingPart } = answer;
  const execution = typedExecution(payload);
  if (parts.length === 0) {
    const hasFailed = execution
      ? isIncomplete(execution)
      : isFailedStatus(payload.status);
    logWarn(
      hasFailed ? "In-data answer failed" : "In-data answer had no result",
    );
    return;
  }
  if (hasMissingPart || parts.some((part) => part.type === "unsupported")) {
    logWarn(
      "In-data answer shown in part",
      execution
        ? { types: loggedTypes(execution) }
        : { kinds: entryKinds(payload.entries) },
    );
  }
}

function getMessageId(msg: unknown, idx: number): string {
  if (
    msg &&
    typeof msg === "object" &&
    "id" in msg &&
    typeof (msg as { id?: unknown }).id === "string"
  ) {
    return (msg as { id: string }).id;
  }
  return String(idx);
}

type MessageType = "user" | "ai";

export function parseConversationMessage(
  msg: ConversationMessage,
  idx: number,
): Message {
  let content = "";

  if (msg.kind === 0) {
    // User message (old format) - extract query
    const payload = msg.data?.payload;
    if (
      payload &&
      typeof payload === "object" &&
      !Array.isArray(payload) &&
      "query" in payload
    ) {
      content = (payload as { query?: string }).query || "";
    } else {
      content = "";
    }
  } else if (msg.kind === 1) {
    // AI message (old format) - extract dataset names from payload array
    let relatedDatasetIds: string[] = [];
    let datasetProposal: ProposedDataset[] = [];
    if (Array.isArray(msg.data?.payload)) {
      datasetProposal = toProposedDatasets(
        msg.data.payload.map((item) => item.dataset),
      );
      relatedDatasetIds = datasetProposal.map((dataset) => dataset.id);
      const names = datasetProposal.map((dataset) => dataset.title);

      if (names.length > 0) {
        if (names.length === 1) {
          content = `Given your question, the following dataset might be useful: ${names[0]}`;
        } else {
          content = `Given your question, the following datasets might be useful:\n\n${names
            .map((n) => `• ${n}`)
            .join("\n")}`;
        }
      } else {
        content =
          "Given your question, some datasets might be useful, but no names were found.";
      }
    } else {
      content =
        typeof msg.data?.payload === "string"
          ? msg.data.payload
          : JSON.stringify(msg.data?.payload);
    }

    return {
      id: msg.id || getMessageId(msg, idx),
      type: "ai" as MessageType,
      content,
      timestamp: msg.createdAt,
      sources: relatedDatasetIds.length,
      relatedDatasetIds,
      datasetProposal,
    };
  } else if (msg.kind === 2) {
    // User message (new format) - extract question and datasetIds
    const payload = msg.data?.payload;
    let userDatasetIds: string[] = [];
    if (
      payload &&
      typeof payload === "object" &&
      !Array.isArray(payload) &&
      "question" in payload
    ) {
      content = (payload as { question?: string }).question || "";
      if ("datasetIds" in payload && Array.isArray(payload.datasetIds)) {
        userDatasetIds = (payload.datasetIds as unknown[]).filter(
          (id) => typeof id === "string",
        ) as string[];
      }
    } else {
      content = "";
    }

    return {
      id: msg.id || getMessageId(msg, idx),
      type: "user" as MessageType,
      content,
      timestamp: msg.createdAt,
      datasetIds: userDatasetIds,
    };
  } else if (msg.kind === 3) {
    const payload = (msg.data?.payload ?? {}) as AnswerPayload;
    return answerMessage(
      msg.id || getMessageId(msg, idx),
      msg.createdAt,
      readPayload(payload, []),
      [],
      savedCoordinates(payload),
    );
  }

  return {
    id: msg.id || getMessageId(msg, idx),
    type: ((msg as any)?.kind % 2 === 0 ? "user" : "ai") as MessageType,
    content,
    timestamp: (msg as any)?.createdAt,
  };
}

const temporaryMessageId = (): string =>
  `temp-ai-${Date.now()}-${Math.random().toString(36).substring(7)}`;

export function parseSearchInDataExploreResponse(
  apiResponse: unknown,
  datasetIds: string[],
): Message | null {
  if (!apiResponse || typeof apiResponse !== "object") {
    return null;
  }

  const response = apiResponse as AnswerPayload & { result?: AnswerPayload };
  const payload = typedExecution(response) ? response : response.result;
  if (!payload) {
    return null;
  }

  const answer = readPayload(payload, datasetIds);
  logNewAnswer(payload, answer);
  return answerMessage(
    temporaryMessageId(),
    new Date(),
    answer,
    datasetIds,
    newCoordinates(payload),
  );
}

export function extractRecommendations(
  apiResponse: unknown,
  limit: number,
): string[] {
  if (!apiResponse || typeof apiResponse !== "object") {
    return [];
  }

  const response = apiResponse as {
    result?: Array<{ query?: string | null }> | null;
    next_queries?: unknown;
  };

  if (Array.isArray(response.result)) {
    return response.result
      .map((item) => item.query)
      .filter((query): query is string => Boolean(query))
      .slice(0, limit);
  }

  if (Array.isArray(response.next_queries)) {
    return response.next_queries
      .filter((query): query is string => typeof query === "string")
      .slice(0, limit);
  }

  if (Array.isArray(apiResponse)) {
    return apiResponse
      .filter((query): query is string => typeof query === "string")
      .slice(0, limit);
  }

  return [];
}
