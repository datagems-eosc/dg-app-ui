import { canChatWithDataset, type GlobalPermissions } from "./permission";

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

export function dropNotice(path: DropPath, count: number): string | undefined {
  if (count <= 0) return undefined;
  const wording = DROP_WORDING[path];
  return count === 1 ? wording.one : wording.many(count);
}

export function droppedDatasetsNotice(count: number): string {
  return dropNotice("handover", count) ?? "";
}

export const HANDOVER_FAILED_NOTICE =
  "We couldn't load the datasets you selected. Reload the page to try again, or select them again from Datasets.";

export const REOPEN_FAILED_NOTICE =
  "We couldn't load this conversation's datasets. Reload the page to try again, or select datasets for your next question.";

export const COLLECTION_FAILED_NOTICE =
  "We couldn't load this collection's datasets. Pick it again to retry.";

export const COLLECTION_EMPTY_NOTICE =
  "This collection has no datasets you can search right now.";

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
  ids: string[];
  names: Record<string, string>;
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
