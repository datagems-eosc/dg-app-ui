/**
 * Resolving a handed-over selection (D5): which of the handed-over datasets
 * Chat keeps, their names, and the notices for what it could not keep.
 */

import { canChatWithDataset, type GlobalPermissions } from "./permission";

/** Where datasets were left out of a chat selection (D10). */
export type DropPath =
  | "handover"
  | "selectAll"
  | "collection"
  | "proposal"
  | "reopened";

const DROP_WORDING: Record<
  DropPath,
  { one: string; many: (count: number) => string }
> = {
  handover: {
    one: "1 dataset was removed because you cannot search it or it no longer exists.",
    many: (n) =>
      `${n} datasets were removed because you cannot search them or they no longer exist.`,
  },
  selectAll: {
    one: "1 dataset wasn't selected because you can't search it.",
    many: (n) =>
      `${n} datasets weren't selected because you can't search them.`,
  },
  collection: {
    one: "1 dataset from this collection wasn't added because you can't search it or it's no longer available.",
    many: (n) =>
      `${n} datasets from this collection weren't added because you can't search them or they're no longer available.`,
  },
  proposal: {
    one: "1 dataset found for your question wasn't proposed because you can't search it.",
    many: (n) =>
      `${n} datasets found for your question weren't proposed because you can't search them.`,
  },
  reopened: {
    one: "1 dataset from this conversation wasn't selected because you can't search it or it's no longer available.",
    many: (n) =>
      `${n} datasets from this conversation weren't selected because you can't search them or they're no longer available.`,
  },
};

/**
 * The notice under the Selected Datasets header for datasets left out on
 * `path`; none when nothing was left out (placeholder wording, HI-06).
 */
export function dropNotice(path: DropPath, count: number): string | undefined {
  if (count <= 0) return undefined;
  const wording = DROP_WORDING[path];
  return count === 1 ? wording.one : wording.many(count);
}

/** The hand-over notice (D5). */
export function droppedDatasetsNotice(count: number): string {
  return dropNotice("handover", count) ?? "";
}

/** Says what to do next; Chat appends the Gateway support reference. */
export const HANDOVER_FAILED_NOTICE =
  "We couldn't load the datasets you selected. Reload the page to try again, or select them again from Datasets.";

/** A picked collection whose datasets could not be checked (placeholder, HI-06). */
export const COLLECTION_FAILED_NOTICE =
  "We couldn't load this collection's datasets. Pick it again to retry.";

/**
 * A picked collection with nothing to select and nothing left out: the
 * Gateway lists no dataset for it (CS-03; placeholder, HI-06).
 */
export const COLLECTION_EMPTY_NOTICE =
  "This collection has no datasets you can search right now.";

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
