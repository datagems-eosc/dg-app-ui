import { useCollections } from "@/contexts/CollectionsContext";

export function useCollectionByName(name: string) {
  const {
    collections,
    apiCollections,
    isLoadingApiCollections: isLoading,
    apiCollectionsError: error,
  } = useCollections();
  const candidates = isLoading || error ? apiCollections : collections;
  const normalized = name.trim().toLowerCase();
  const collection = candidates.find(
    (c) => c.name?.trim().toLowerCase() === normalized,
  );

  return { collectionId: collection?.id ?? null, isLoading, error };
}
