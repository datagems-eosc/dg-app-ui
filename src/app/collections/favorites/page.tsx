"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Browse from "@/components/Browse";
import DashboardLayout from "@/components/DashboardLayout";
import { useDataset } from "@/contexts/DatasetContext";
import { chatUrlForDatasets } from "@/lib/chatSelection/handover";
import { getNavigationUrl } from "@/lib/utils";

export default function FavoritesPage() {
  const { favoriteDatasets, isFavoritesLoading } = useDataset();
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>([]);
  const [showSelectedPanel, setShowSelectedPanel] = useState(false);
  const [_isLoaded, setIsLoaded] = useState(false);
  const router = useRouter();
  const availableSelection = selectedDatasets.filter((id) =>
    favoriteDatasets.some((dataset) => dataset.id === id),
  );

  useEffect(() => {
    setIsLoaded(true); // Mark as loaded
  }, []);

  const handleChatWithData = () => {
    router.push(getNavigationUrl(chatUrlForDatasets(availableSelection)));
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
