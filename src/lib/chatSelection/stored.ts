import { queryDatasetsByIds } from "@/lib/datasetLookup";
import { DATASETS_UNAVAILABLE } from "@/lib/messageUtils";
import type { GlobalPermissions } from "./permission";
import {
  HANDOVER_DATASET_FIELDS,
  type HandoverDataset,
  resolveHandover,
} from "./resolve";

interface StoredMessage {
  data?: { payload?: unknown };
  createdAt?: string;
}

type DatasetQueryApi = Parameters<typeof queryDatasetsByIds>[0];

const storedDatasetId = (item: unknown): string | undefined => {
  const id = (item as { dataset?: { id?: unknown } } | null)?.dataset?.id;
  return typeof id === "string" && id !== "" ? id : undefined;
};

function storedResultIds(messages: readonly StoredMessage[]): string[] {
  const ids: string[] = [];
  for (const message of messages) {
    const payload = message?.data?.payload;
    if (!Array.isArray(payload)) continue;
    for (const item of payload) {
      const id = storedDatasetId(item);
      if (id) ids.push(id);
    }
  }
  return ids;
}

function latestProposalIds(messages: readonly StoredMessage[]): string[] {
  const latest = messages
    .filter((message) => storedResultIds([message]).length > 0)
    .reduce<StoredMessage | undefined>(
      (last, message) =>
        (message.createdAt ?? "") >= (last?.createdAt ?? "") ? message : last,
      undefined,
    );
  return latest ? storedResultIds([latest]) : [];
}

const unique = (ids: readonly string[]) => [...new Set(ids)];

export interface ReopenSources {
  tab: readonly string[] | null;
  saved: readonly string[];
  messages: readonly StoredMessage[];
}

export interface ReopenedSelection {
  ids: string[];
  dropped: number;
  searchable: string[];
}

export async function reopenedSelection(
  api: DatasetQueryApi,
  { tab, saved, messages }: ReopenSources,
  globalPermissions?: GlobalPermissions,
): Promise<ReopenedSelection> {
  const proposed = unique(storedResultIds(messages));
  const source = unique(
    tab ?? (saved.length > 0 ? saved : latestProposalIds(messages)),
  );
  const candidates = unique([...(tab ?? []), ...saved, ...proposed]);
  if (candidates.length === 0) return { ids: [], dropped: 0, searchable: [] };
  const items = await queryDatasetsByIds<HandoverDataset>(
    api,
    candidates,
    HANDOVER_DATASET_FIELDS,
  );
  const searchable = resolveHandover(candidates, items, globalPermissions);
  const selected = resolveHandover(source, items, globalPermissions);
  return {
    ids: selected.ids,
    dropped: selected.dropped,
    searchable: searchable.ids,
  };
}

export function keepSearchableStoredResults<T extends StoredMessage>(
  messages: T[],
  searchable: ReadonlySet<string> | null,
): T[] {
  if (!searchable) return messages;
  return messages.map((message) => {
    const payload = message?.data?.payload;
    if (!Array.isArray(payload) || payload.length === 0) return message;
    const kept = payload.filter((item) => {
      const id = storedDatasetId(item);
      return id === undefined || searchable.has(id);
    });
    return {
      ...message,
      data: {
        ...message.data,
        payload: kept.length > 0 ? kept : DATASETS_UNAVAILABLE,
      },
    };
  });
}

export function hideUncheckedStoredResults<T extends StoredMessage>(
  messages: T[],
): T[] {
  return messages.map((message) => {
    const payload = message?.data?.payload;
    if (!Array.isArray(payload) || payload.length === 0) return message;
    return {
      ...message,
      data: { ...message.data, payload: DATASETS_UNAVAILABLE },
    };
  });
}
