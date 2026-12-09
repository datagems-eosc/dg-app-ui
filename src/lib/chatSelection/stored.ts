import { queryDatasetsByIds } from "@/lib/datasetLookup";
import { logWarn } from "@/lib/logger";
import type { GlobalPermissions } from "./permission";
import {
  HANDOVER_DATASET_FIELDS,
  type HandoverDataset,
  resolveHandover,
} from "./resolve";

interface StoredMessage {
  data?: { payload?: unknown };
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
  const source = unique(tab ?? (saved.length > 0 ? saved : proposed));
  const candidates = unique([...(tab ?? []), ...saved, ...proposed]);
  if (candidates.length === 0) return { ids: [], dropped: 0, searchable: [] };
  try {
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
  } catch {
    logWarn("Reopened conversation datasets could not be checked", {
      count: candidates.length,
    });
    return { ids: [], dropped: 0, searchable: [] };
  }
}

export function keepSearchableStoredResults<T extends StoredMessage>(
  messages: T[],
  searchable: ReadonlySet<string> | null,
): T[] {
  if (!searchable) return messages;
  return messages.map((message) => {
    const payload = message?.data?.payload;
    if (!Array.isArray(payload)) return message;
    const kept = payload.filter((item) => {
      const id = storedDatasetId(item);
      return id === undefined || searchable.has(id);
    });
    return { ...message, data: { ...message.data, payload: kept } };
  });
}
