/**
 * The selection of a reopened conversation (D8, D18): this tab's selection,
 * else the conversation's saved datasets, else its stored discovery results,
 * each kept only when the user may search it now.
 */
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

/** Each stored result's dataset, in stored order. */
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
  /** This tab's selection for the conversation; `null` when it has none. */
  tab: readonly string[] | null;
  /** The conversation's datasets saved on the Gateway. */
  saved: readonly string[];
  /** The conversation's stored messages, for its discovery results. */
  messages: readonly StoredMessage[];
}

export interface ReopenedSelection {
  ids: string[];
  /** Datasets of the chosen source left out: not searchable or gone. */
  dropped: number;
  /** Every dataset of any source the user may search now (D13 filter). */
  searchable: string[];
}

/**
 * Picks the first source that exists (an empty tab selection counts: the
 * user deselected everything) and checks it, together with the others for
 * the proposal filter, in one lookup. A stored ID says nothing about access
 * now, so no source is trusted. When the lookup fails, nothing is selected.
 */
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

/**
 * A reopened conversation's messages with each stored discovery result
 * whose dataset is not in `searchable` left out, so its proposal offers only
 * what a fresh proposal would (D13). Results without a dataset stay; `null`
 * changes nothing.
 */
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
