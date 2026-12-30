"use client";

import { useCallback, useState } from "react";
import Browse from "@/components/Browse";
import DashboardLayout from "@/components/DashboardLayout";
import { useChatWithDatasets } from "@/hooks/useChatWithDatasets";
import { useDatasetSearch } from "@/hooks/useDatasetSearch";
import { useCollectionByName } from "./useCollectionByName";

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
  const { collectionId, isLoading, error } =
    useCollectionByName(collectionName);
  const unavailable =
    collectionId || isLoading
      ? null
      : (error ?? {
          text: `The ${collectionName} collection could not be found.`,
        });

  const search = useDatasetSearch({
    scope: collectionId ? { kind: "collection", id: collectionId } : null,
  });
  const view = unavailable
    ? {
        ...search,
        datasets: [],
        isLoading: false,
        error: unavailable,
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
