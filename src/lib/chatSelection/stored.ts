/**
 * The selection of a reopened conversation (D8): its own datasets plus the
 * stored discovery results the user may still search.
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

/** Each stored result's dataset once, leaving out `known`. */
function storedResultIds(
  known: readonly string[],
  messages: readonly StoredMessage[],
): string[] {
  const ids: string[] = [];
  for (const message of messages) {
    const payload = message?.data?.payload;
    if (!Array.isArray(payload)) continue;
    for (const item of payload) {
      const id = storedDatasetId(item);
      if (id && !known.includes(id) && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

export interface ReopenedSelection {
  ids: string[];
  /** Stored results left out because they can't be searched or are gone. */
  dropped: number;
}

/**
 * `known` first, then the stored results the Gateway says the user may search
 * now, in stored order. A stored result does not say this reliably: the
 * Gateway leaves `permissions` out both for results stored before Chat asked
 * for it and for users without dataset grants. When the lookup fails, only
 * `known` is kept and nothing is counted as dropped.
 */
export async function reopenedSelection(
  api: DatasetQueryApi,
  known: readonly string[],
  messages: readonly StoredMessage[],
  globalPermissions?: GlobalPermissions,
): Promise<ReopenedSelection> {
  const candidates = storedResultIds(known, messages);
  if (candidates.length === 0) return { ids: [...known], dropped: 0 };
  try {
    const items = await queryDatasetsByIds<HandoverDataset>(
      api,
      candidates,
      HANDOVER_DATASET_FIELDS,
    );
    const resolved = resolveHandover(candidates, items, globalPermissions);
    return { ids: [...known, ...resolved.ids], dropped: resolved.dropped };
  } catch {
    logWarn("Stored discovery results could not be checked", {
      count: candidates.length,
    });
    return { ids: [...known], dropped: 0 };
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
