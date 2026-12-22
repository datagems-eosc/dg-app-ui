import { useCollections } from "@/contexts/CollectionsContext";

export function useCollectionByName(name: string) {
  const {
    collections,
    isLoadingApiCollections: isLoading,
    apiCollectionsError: error,
  } = useCollections();
  if (isLoading || error) return { collectionId: null, isLoading, error };

  const normalized = name.trim().toLowerCase();
  const collection = collections.find(
    (c) => c.name?.trim().toLowerCase() === normalized,
  );

  return { collectionId: collection?.id ?? null, isLoading, error };
}
