"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Browse from "@/components/Browse";
import CreateCollectionModal from "@/components/CreateCollectionModal";
import DashboardLayout from "@/components/DashboardLayout";
import { useDataset } from "@/contexts/DatasetContext";
import { getNavigationUrl } from "@/lib/utils";

export default function FavoritesPage() {
  const { favoriteDatasets, isFavoritesLoading } = useDataset();
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>([]);
  const [showSelectedPanel, setShowSelectedPanel] = useState(false);
  const [_isLoaded, setIsLoaded] = useState(false);
  const [showCreateCollectionModal, setShowCreateCollectionModal] =
    useState(false);
  const router = useRouter();
  const availableSelection = selectedDatasets.filter((id) =>
    favoriteDatasets.some((dataset) => dataset.id === id),
  );

  // On mount: clear any previous chat selection as this is not the chat page
  useEffect(() => {
    localStorage.removeItem("chatSelectedDatasets");
    setIsLoaded(true); // Mark as loaded
  }, []);

  // Do not persist selections by default on this page

  const handleChatWithData = () => {
    // Persist only when user explicitly opts to chat
    localStorage.setItem(
      "chatSelectedDatasets",
      JSON.stringify(availableSelection),
    );
    router.push(getNavigationUrl("/chat"));
  };

  const handleReopenSidebar = () => {
    setShowSelectedPanel(true);
  };

  const handleCloseSidebar = () => {
    setShowSelectedPanel(false);
  };

  // Browse asks for a selection first.
  const handleAddToCollection = () => {
    setShowCreateCollectionModal(true);
  };

  const handleCreateCollection = (_name: string) => {
    // Collections are now created via API in the CreateCollectionModal
    // This function is kept for backward compatibility but doesn't do anything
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
          onAddToCollection={handleAddToCollection}
        />

        <CreateCollectionModal
          isVisible={showCreateCollectionModal && availableSelection.length > 0}
          onClose={() => setShowCreateCollectionModal(false)}
          onCreateCollection={handleCreateCollection}
          selectedDatasets={availableSelection}
          datasets={favoriteDatasets}
        />
      </div>
    </DashboardLayout>
  );
}
