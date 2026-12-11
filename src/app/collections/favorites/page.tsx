"use client";

import { useState } from "react";
import Browse from "@/components/Browse";
import DashboardLayout from "@/components/DashboardLayout";
import { useDataset } from "@/contexts/DatasetContext";
import { useChatWithDatasets } from "@/hooks/useChatWithDatasets";

export default function FavoritesPage() {
  const { favoriteDatasets, isFavoritesLoading } = useDataset();
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>([]);
  const [showSelectedPanel, setShowSelectedPanel] = useState(false);
  const chatWithDatasets = useChatWithDatasets();
  const availableSelection = selectedDatasets.filter((id) =>
    favoriteDatasets.some((dataset) => dataset.id === id),
  );

  const handleChatWithData = () => {
    chatWithDatasets(availableSelection);
  };

  const handleReopenSidebar = () => {
    setShowSelectedPanel(true);
  };

  const handleCloseSidebar = () => {
    setShowSelectedPanel(false);
  };

  return (
    <DashboardLayout>
      <div className="relative p-6">
        <Browse
          datasets={favoriteDatasets}
          collectionListShownOnly
          title="Favorite Datasets"
          subtitle="List of all datasets"
          isLoading={isFavoritesLoading}
          showSelectAll={true}
          selectedDatasets={availableSelection}
          onSelectedDatasetsChange={setSelectedDatasets}
          showSelectedPanel={showSelectedPanel}
          onCloseSidebar={handleCloseSidebar}
          onReopenSidebar={handleReopenSidebar}
          onChatWithData={handleChatWithData}
        />
      </div>
    </DashboardLayout>
  );
}
