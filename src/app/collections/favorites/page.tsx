"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Browse from "@/components/Browse";
import CreateCollectionModal from "@/components/CreateCollectionModal";
import DashboardLayout from "@/components/DashboardLayout";
import { useCollections } from "@/contexts/CollectionsContext";
import { useDataset } from "@/contexts/DatasetContext";
import { mockDatasets } from "@/data/dataset";
import { chatUrlForDatasets } from "@/lib/chatSelection/handover";
import { getNavigationUrl } from "@/lib/utils";

export default function FavoritesPage() {
  const { favoriteDatasets, isFavoritesLoading } = useDataset();
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>([]);
  const [showSelectedPanel, setShowSelectedPanel] = useState(false);
  const [_isLoaded, setIsLoaded] = useState(false);
  const [showCreateCollectionModal, setShowCreateCollectionModal] =
    useState(false);
  const router = useRouter();

  useEffect(() => {
    setIsLoaded(true); // Mark as loaded
  }, []);

  const handleChatWithData = () => {
    router.push(getNavigationUrl(chatUrlForDatasets(selectedDatasets)));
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
          selectedDatasets={selectedDatasets}
          onSelectedDatasetsChange={setSelectedDatasets}
          showSelectedPanel={showSelectedPanel}
          onCloseSidebar={handleCloseSidebar}
          onReopenSidebar={handleReopenSidebar}
          onChatWithData={handleChatWithData}
          onAddToCollection={handleAddToCollection}
        />

        <CreateCollectionModal
          isVisible={showCreateCollectionModal}
          onClose={() => setShowCreateCollectionModal(false)}
          onDatasetsAdded={() => {
            setSelectedDatasets([]);
            setShowSelectedPanel(false);
          }}
          onCreateCollection={handleCreateCollection}
          selectedDatasets={selectedDatasets}
          datasets={mockDatasets}
        />
      </div>
    </DashboardLayout>
  );
}
