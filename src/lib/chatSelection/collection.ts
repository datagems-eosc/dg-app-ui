/**
 * The chat selection a picked collection gives (D11): its datasets the user
 * may search, named by the Gateway, through the same check as a hand-over.
 * Fails when any lookup fails; the caller selects nothing then.
 */

import {
  MAX_DATASETS_PER_QUERY,
  queryDatasetsByIds,
} from "@/lib/datasetLookup";
import type { Collection } from "@/types/collection";
import type { GlobalPermissions } from "./permission";
import {
  HANDOVER_DATASET_FIELDS,
  type HandoverDataset,
  type ResolvedHandover,
  resolveHandover,
} from "./resolve";

type DatasetQueryApi = Parameters<typeof queryDatasetsByIds>[0];

type PickedCollection = Pick<Collection, "id" | "datasets" | "datasetIds"> &
  Partial<Collection>;

function listedIds(collection: PickedCollection): string[] {
  const fromDatasets = (collection.datasets ?? []).map((d) => d?.id);
  const ids = fromDatasets.length > 0 ? fromDatasets : collection.datasetIds;
  return (ids ?? []).filter(
    (id): id is string => typeof id === "string" && id !== "",
  );
}

/** Every dataset of the collection, page by page (no overall cap). */
async function allCollectionDatasets(
  api: DatasetQueryApi,
  collectionId: string,
): Promise<HandoverDataset[]> {
  const items: HandoverDataset[] = [];
  const seen = new Set<string>();
  for (let offset = 0; ; offset += MAX_DATASETS_PER_QUERY) {
    const answer = await api.queryDatasets({
      project: { fields: [...HANDOVER_DATASET_FIELDS] },
      collectionIds: [collectionId],
      page: { Offset: offset, Size: MAX_DATASETS_PER_QUERY },
      Order: { Items: ["+code"] },
    });
    const page = (answer?.items ?? []) as HandoverDataset[];
    const fresh = page.filter((d) => d?.id && !seen.has(d.id));
    for (const d of fresh) seen.add(d.id as string);
    items.push(...fresh);
    // A short page ends the list; a repeated one means paging is ignored.
    if (page.length < MAX_DATASETS_PER_QUERY || fresh.length === 0) {
      return items;
    }
  }
}

export async function collectionSelection(
  api: DatasetQueryApi,
  collection: PickedCollection,
  globalPermissions?: GlobalPermissions,
): Promise<ResolvedHandover> {
  const listed = listedIds(collection);
  if (listed.length > 0) {
    const items = await queryDatasetsByIds<HandoverDataset>(
      api,
      listed,
      HANDOVER_DATASET_FIELDS,
    );
    return resolveHandover(listed, items, globalPermissions);
  }
  const items = await allCollectionDatasets(api, collection.id);
  return resolveHandover(
    items.map((d) => d.id as string),
    items,
    globalPermissions,
  );
}
