/**
 * Resolving a handed-over selection (D5): which of the handed-over datasets
 * Chat keeps, their names, and the notices for what it could not keep.
 */

import { canChatWithDataset, type GlobalPermissions } from "./permission";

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
  globalPermissions?: GlobalPermissions,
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
    if (!dataset || !canChatWithDataset(dataset, globalPermissions)) continue;
    ids.push(id);
    if (dataset.name) names[id] = dataset.name;
  }
  return { ids, names, dropped: handedOver.length - ids.length };
}
