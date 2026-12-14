"use client";

import { useCallback, useMemo, useState } from "react";
import Browse from "@/components/Browse";
import DashboardLayout from "@/components/DashboardLayout";
import { useCollections } from "@/contexts/CollectionsContext";
import { useChatWithDatasets } from "@/hooks/useChatWithDatasets";
import { useDatasetSearch } from "@/hooks/useDatasetSearch";
import { ApiErrorMessage } from "@/lib/apiErrors";

interface UseCasePageClientProps {
  collectionName: string;
  title: string;
  subtitle: string;
  withLayout?: boolean;
}

export default function UseCasePageClient({
  collectionName,
  title,
  subtitle,
  withLayout = true,
}: UseCasePageClientProps) {
  const chatWithDatasets = useChatWithDatasets();
  const { apiCollections, isLoadingApiCollections, apiCollectionsFailed } =
    useCollections();

  // The use case lists one built-in collection, found by name among the
  // built-in ones only (a user's own collection may share the name). Nothing
  // is requested until it is known.
  const collectionId = useMemo(() => {
    const normalized = collectionName.toLowerCase().trim();
    return (
      apiCollections.find((c) => c.name?.toLowerCase().trim() === normalized)
        ?.id ?? null
    );
  }, [apiCollections, collectionName]);
  // Why nothing can be listed, once the collection list has settled.
  const unavailable =
    collectionId || isLoadingApiCollections
      ? null
      : apiCollectionsFailed
        ? ApiErrorMessage.FETCH_COLLECTIONS_FAILED
        : `The ${collectionName} collection could not be found.`;

  const search = useDatasetSearch({
    scope: collectionId ? { kind: "collection", id: collectionId } : null,
  });
  const view = unavailable
    ? {
        ...search,
        datasets: [],
        isLoading: false,
        error: { text: unavailable },
      }
    : search;

  const [selectedDatasets, setSelectedDatasets] = useState<string[]>([]);
  const [showSelectedPanel, setShowSelectedPanel] = useState(false);

  const handleChatWithData = useCallback(() => {
    chatWithDatasets(selectedDatasets);
  }, [chatWithDatasets, selectedDatasets]);

  const content = (
    <div className="relative p-6">
      <Browse
        {...view}
        title={title}
        subtitle={subtitle}
        showSelectAll={true}
        showSearchAndFilters={true}
        selectedDatasets={selectedDatasets}
        onSelectedDatasetsChange={setSelectedDatasets}
        showSelectedPanel={showSelectedPanel}
        onCloseSidebar={() => setShowSelectedPanel(false)}
        onReopenSidebar={() => setShowSelectedPanel(true)}
        onChatWithData={handleChatWithData}
      />
    </div>
  );

  if (!withLayout) return content;

  return <DashboardLayout>{content}</DashboardLayout>;
}
