/**
 * Which datasets may be selected for chat (CS-02).
 *
 * Chat runs in-dataset discovery over the selection, which needs the user's
 * `SearchDataset` grant. The Gateway decides that grant; this only reads what
 * it returned on the dataset (`permissions.searchDataset` projection). Absent,
 * unreadable or denied permission data is not searchable: fail closed.
 */

import { decodeCallerPermissions } from "@/lib/datasetPermissions/decode";

/** Short reason shown on a disabled Select (placeholder wording, HI-06). */
export const CHAT_SELECT_DISABLED_REASON =
  "You can't search this dataset, so it can't be used in chat";

export function canChatWithDataset(dataset: {
  permissions?: unknown;
}): boolean {
  const decoded = decodeCallerPermissions(dataset.permissions);
  return decoded.kind === "read" && decoded.capabilities.includes("search");
}

/** Notice under the Selected Datasets header (placeholder wording, HI-06). */
export function droppedDatasetsNotice(count: number): string {
  return count === 1
    ? "1 dataset was removed because you cannot search it or it no longer exists."
    : `${count} datasets were removed because you cannot search them or they no longer exist.`;
}

/** Says what to do next; Chat appends the Gateway support reference. */
export const HANDOVER_FAILED_NOTICE =
  "We couldn't load the datasets you selected. Reload the page to try again, or select them again from Datasets.";

/** Fields Chat requests to resolve a hand-over: only what it uses. */
export const HANDOVER_DATASET_FIELDS = [
  "id",
  "name",
  "permissions.searchDataset",
] as const;

export interface HandoverDataset {
  id?: string;
  name?: string;
  permissions?: unknown;
}

export interface ResolvedHandover {
  /** Handed-over IDs the Gateway returned with the search grant, in order. */
  ids: string[];
  names: Record<string, string>;
  /** Handed-over IDs that were not kept (unknown, inaccessible, not searchable). */
  dropped: number;
}

export function resolveHandover(
  handedOver: readonly string[],
  returned: readonly HandoverDataset[],
): ResolvedHandover {
  const byId = new Map<string, HandoverDataset>();
  for (const dataset of returned) {
    if (typeof dataset?.id === "string") {
      byId.set(dataset.id.toLowerCase(), dataset);
    }
  }
  const ids: string[] = [];
  const names: Record<string, string> = {};
  for (const id of handedOver) {
    const dataset = byId.get(id.toLowerCase());
    if (!dataset || !canChatWithDataset(dataset)) continue;
    ids.push(id);
    if (dataset.name) names[id] = dataset.name;
  }
  return { ids, names, dropped: handedOver.length - ids.length };
}
