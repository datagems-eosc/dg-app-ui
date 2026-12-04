"use client";

import { Toast } from "@ui/Toast";
import { Edit3, Plus, Save, Trash2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import AddDatasetsModal from "@/components/AddDatasetsModal";
import Browse from "@/components/Browse";
import CreateCollectionModal from "@/components/CreateCollectionModal";
import DashboardLayout from "@/components/DashboardLayout";
import { FeatureFlagGuard } from "@/components/FeatureFlagGuard";
import { APP_ROUTES } from "@/config/appUrls";
import { TOAST_MESSAGES } from "@/constants/toastMessages.mjs";
import { useCollections } from "@/contexts/CollectionsContext";
import type { DatasetWithCollections } from "@/data/dataset";
import { useApi } from "@/hooks/useApi";
import { useDatasetSearch } from "@/hooks/useDatasetSearch";
import { logError } from "@/lib/logger";
import { getNavigationUrl } from "@/lib/utils";

export default function CustomCollectionPage() {
  const { sessionPrincipalId, authAvailability } = useApi();
  const id = useParams()?.id;
  const collectionId = typeof id === "string" ? id : null;

  return (
    <FeatureFlagGuard flag="customCollection">
      {sessionPrincipalId ? (
        <CustomCollection
          key={JSON.stringify([collectionId, sessionPrincipalId])}
          collectionId={collectionId}
        />
      ) : (
        <DashboardLayout>
          {authAvailability === "loading" ? (
            <p className="p-6" role="status">
              Loading your session…
            </p>
          ) : (
            <p className="p-6" role="alert">
              Sign in again to view this collection.
            </p>
          )}
        </DashboardLayout>
      )}
    </FeatureFlagGuard>
  );
}

function CustomCollection({ collectionId }: { collectionId: string | null }) {
  const router = useRouter();
  const {
    collections,
    extraCollections,
    isLoadingExtraCollections,
    addCollection,
    updateCollection,
    removeCollection,
    notifyCollectionModified,
  } = useCollections();

  // All useState and useEffect hooks must be called before any early return
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>([]);
  const [showSelectedPanel, setShowSelectedPanel] = useState(false);
  const [showCreateCollectionModal, setShowCreateCollectionModal] =
    useState(false);
  const [showAddDatasetsModal, setShowAddDatasetsModal] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const activeSave = useRef<AbortController | null>(null);
  const [editedName, setEditedName] = useState("");
  const [editedDatasetIds, setEditedDatasetIds] = useState<string[]>([]);
  const [addedDatasets, setAddedDatasets] = useState<DatasetWithCollections[]>(
    [],
  );
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [toastType, setToastType] = useState<"success" | "error">("success");
  const api = useApi();

  const customCollection = extraCollections.find(
    (entry) => entry.id === collectionId,
  );
  const collection =
    customCollection ?? collections.find((entry) => entry.id === collectionId);
  const members = useDatasetSearch({
    scope: collection
      ? { kind: customCollection ? "custom" : "collection", id: collection.id }
      : null,
  });
  const membershipPending = isUpdating || members.isLoading;
  const memberIds = new Set(members.datasets.map((dataset) => dataset.id));
  const pendingAdditions = addedDatasets.filter(
    (dataset) => !memberIds.has(dataset.id),
  );
  if (pendingAdditions.length !== addedDatasets.length) {
    setAddedDatasets(pendingAdditions);
  }

  useLayoutEffect(() => () => activeSave.current?.abort(), []);

  useEffect(() => {
    // Non-chat page: always clear saved selection to avoid leakage
    localStorage.removeItem("chatSelectedDatasets");
  }, []);

  // Do not persist selections by default on this page

  if (!collection && isLoadingExtraCollections && collectionId) {
    return (
      <DashboardLayout>
        <p className="p-6" role="status">
          Loading collection…
        </p>
      </DashboardLayout>
    );
  }

  const collectionDatasets = isEditMode
    ? [...members.datasets, ...pendingAdditions].filter((dataset) =>
        editedDatasetIds.includes(dataset.id),
      )
    : members.datasets;
  const availableSelection = selectedDatasets.filter((id) =>
    collectionDatasets.some((dataset) => dataset.id === id),
  );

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

  const handleCreateCollection = (name: string) => {
    addCollection(name, availableSelection);
    alert(
      `Collection "${name}" created successfully with ${availableSelection.length} datasets!`,
    );
  };

  const handleEditClick = () => {
    if (!collection) return;
    setIsEditMode(true);
    setEditedName(collection.name);
    setAddedDatasets([]);
    setEditedDatasetIds(members.datasets.map((dataset) => dataset.id));
  };

  const handleCancelEdit = () => {
    setIsEditMode(false);
    setEditedName("");
    setEditedDatasetIds([]);
  };

  const handleSaveChanges = async () => {
    if (!collection || !editedName.trim() || membershipPending || members.error)
      return;

    const save = new AbortController();
    activeSave.current = save;
    setIsUpdating(true);
    try {
      for (const dataset of pendingAdditions) {
        if (!editedDatasetIds.includes(dataset.id)) continue;
        await api.addDatasetToUserCollection(
          collection.id,
          dataset.id,
          save.signal,
        );
        save.signal.throwIfAborted();
        // A retry sends only the additions that have yet to succeed.
        setAddedDatasets((pending) =>
          pending.filter((item) => item.id !== dataset.id),
        );
      }
      await updateCollection(collection.id, {
        name: editedName.trim(),
        datasetIds: editedDatasetIds,
      });
      save.signal.throwIfAborted();
      setIsEditMode(false);
      showToastFromConfig({ message: "Collection updated", type: "success" });
    } catch (error) {
      if (save.signal.aborted) return;
      logError("Failed to save collection changes", error, {
        collectionId: collection.id,
      });
      showToastFromConfig({
        message: "Could not save all collection changes. Try again.",
        type: "error",
      });
    } finally {
      activeSave.current = null;
      if (!save.signal.aborted) {
        members.reload();
        setIsUpdating(false);
        notifyCollectionModified();
      }
    }
  };

  const showToastFromConfig = (config: {
    message: string;
    type: "success" | "error";
  }) => {
    setToastType(config.type);
    setToastMessage(config.message);
    setShowToast(true);
  };

  const handleRemoveDataset = async (datasetId: string) => {
    if (!collection?.id || membershipPending || members.error) return;
    // Optimistic UI update
    const previousIds = editedDatasetIds;
    setEditedDatasetIds((prev) => prev.filter((id) => id !== datasetId));
    if (!memberIds.has(datasetId)) return;
    setIsUpdating(true);
    try {
      await api.removeDatasetFromUserCollection(collection.id, datasetId);
      members.reload();
      notifyCollectionModified();
      showToastFromConfig(
        TOAST_MESSAGES.datasetRemovedFromCollection(collection.name),
      );
    } catch (error) {
      logError("Failed to remove dataset from collection", error, {
        collectionId: collection.id,
        datasetId,
      });
      // Revert on failure
      setEditedDatasetIds(previousIds);
      showToastFromConfig(TOAST_MESSAGES.datasetRemoveFailed);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleBulkRemoveSelectedDatasets = async (datasetIds: string[]) => {
    if (
      !collection?.id ||
      datasetIds.length === 0 ||
      membershipPending ||
      members.error
    )
      return;
    const collectionId = collection.id;
    const collectionName = collection.name;

    // Optimistic UI: remove from edited list (used for display in edit mode)
    // and clear selection.
    const previousIds = editedDatasetIds;
    const previousSelection = selectedDatasets;
    const removeSet = new Set(datasetIds);
    setEditedDatasetIds((prev) => prev.filter((id) => !removeSet.has(id)));
    setSelectedDatasets([]);

    const persistedIds = datasetIds.filter((id) => memberIds.has(id));
    if (persistedIds.length === 0) return;
    setIsUpdating(true);
    const results = await Promise.allSettled(
      persistedIds.map((id) =>
        api.removeDatasetFromUserCollection(collectionId, id),
      ),
    );
    const failures = results
      .map((result, index) => ({ result, datasetId: persistedIds[index] }))
      .filter(({ result }) => result.status === "rejected");

    if (failures.length === 0) {
      members.reload();
      setIsUpdating(false);
      notifyCollectionModified();
      showToastFromConfig(
        persistedIds.length === 1
          ? TOAST_MESSAGES.datasetRemovedFromCollection(collectionName)
          : TOAST_MESSAGES.datasetsRemovedFromCollection(
              persistedIds.length,
              collectionName,
            ),
      );
      return;
    }

    failures.forEach(({ result, datasetId }) => {
      if (result.status === "rejected") {
        logError(
          "Failed to remove dataset from collection (bulk)",
          result.reason,
          {
            collectionId,
            datasetId,
          },
        );
      }
    });

    // Revert UI for failed datasets — only their IDs come back
    const failedIds = new Set(failures.map((f) => f.datasetId));
    setEditedDatasetIds((current) => {
      const merged = [...current];
      for (const id of previousIds) {
        if (failedIds.has(id) && !merged.includes(id)) merged.push(id);
      }
      return merged;
    });
    setSelectedDatasets(previousSelection.filter((id) => failedIds.has(id)));

    // Some succeeded — still notify so sidebar refreshes
    if (failures.length < persistedIds.length) {
      members.reload();
      notifyCollectionModified();
    }
    setIsUpdating(false);
    showToastFromConfig(TOAST_MESSAGES.datasetRemoveFailed);
  };

  const handleAddDatasetsFromModal = (
    selectedRecords: DatasetWithCollections[],
  ) => {
    if (membershipPending || members.error) return;
    const newRecords = selectedRecords.filter(
      (dataset) => !editedDatasetIds.includes(dataset.id),
    );
    setAddedDatasets((previous) => [
      ...previous,
      ...newRecords.filter(
        (dataset) =>
          !memberIds.has(dataset.id) &&
          !previous.some((record) => record.id === dataset.id),
      ),
    ]);
    setEditedDatasetIds((prev) => [
      ...prev,
      ...newRecords.map((dataset) => dataset.id),
    ]);
  };

  const handleDeleteCollection = () => {
    if (!collection) return;
    if (
      confirm(
        `Are you sure you want to delete "${collection.name}"? This action cannot be undone.`,
      )
    ) {
      removeCollection(collection.id);
      // Notify that collections have been modified to refresh sidebar
      notifyCollectionModified();
      router.push(getNavigationUrl("/browse"));
    }
  };

  // Custom action buttons for the Browse component
  const getCustomActionButtons = () => {
    if (isEditMode) {
      return [
        {
          label: "Add Datasets",
          icon: Plus,
          onClick: () => setShowAddDatasetsModal(true),
          disabled: membershipPending || Boolean(members.error),
          variant: "outline" as const,
        },
        {
          label: "Delete Collection",
          icon: Trash2,
          onClick: handleDeleteCollection,
          disabled: membershipPending,
          variant: "outline" as const,
          className: "text-red-600 border-red-300 hover:bg-red-50",
        },
        {
          label: "Cancel",
          onClick: handleCancelEdit,
          disabled: membershipPending,
          variant: "outline" as const,
        },
        {
          label: "Save Changes",
          icon: Save,
          onClick: handleSaveChanges,
          disabled:
            membershipPending || Boolean(members.error) || !editedName.trim(),
          variant: "primary" as const,
        },
      ];
    } else {
      return [
        {
          label: "Edit Collection",
          icon: Edit3,
          onClick: handleEditClick,
          disabled: members.isLoading || Boolean(members.error),
          variant: "outline" as const,
        },
      ];
    }
  };

  // If collection doesn't exist, show error
  if (!collection) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center h-96 p-6">
          <div className="text-center">
            <h1 className="text-H2-24-semibold text-gray-900 mb-2">
              Collection Not Found
            </h1>
            <p className="text-gray-600 mb-4">
              The collection you&apos;re looking for doesn&apos;t exist.
            </p>
            <button
              onClick={() => router.push(getNavigationUrl(APP_ROUTES.BROWSE))}
              className="px-4 py-2 bg-blue-500 text-white rounded-md hover:bg-blue-600"
            >
              Go to Browse
            </button>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const actionButtons = getCustomActionButtons();
  if (members.error) {
    actionButtons.unshift({
      label: "Retry loading datasets",
      onClick: members.reload,
      disabled: membershipPending,
      variant: "outline",
    });
  }

  return (
    <DashboardLayout>
      <div className="relative p-6">
        <Browse
          datasets={collectionDatasets}
          title={collection.name}
          subtitle={`Custom collection • ${collectionDatasets.length} datasets`}
          isLoading={members.isLoading}
          error={members.error}
          showSelectAll={!isEditMode}
          selectedDatasets={availableSelection}
          onSelectedDatasetsChange={setSelectedDatasets}
          showSelectedPanel={showSelectedPanel}
          onCloseSidebar={handleCloseSidebar}
          onReopenSidebar={handleReopenSidebar}
          onChatWithData={!isEditMode ? handleChatWithData : undefined}
          onAddToCollection={handleAddToCollection}
          isEditMode={isEditMode}
          onRemoveDataset={isEditMode ? handleRemoveDataset : undefined}
          onBulkRemoveDatasets={handleBulkRemoveSelectedDatasets}
          customActionButtons={actionButtons}
          isCustomCollection={true}
          collectionName={collection.name}
          collectionId={collection.id}
        />

        <CreateCollectionModal
          isVisible={showCreateCollectionModal}
          onClose={() => setShowCreateCollectionModal(false)}
          onCreateCollection={handleCreateCollection}
          selectedDatasets={availableSelection}
          datasets={collectionDatasets}
        />

        {showAddDatasetsModal && (
          <CollectionDatasetPicker
            onClose={() => setShowAddDatasetsModal(false)}
            onAdd={handleAddDatasetsFromModal}
          />
        )}

        <Toast
          message={toastMessage}
          isVisible={showToast}
          onClose={() => setShowToast(false)}
          type={toastType}
        />
      </div>
    </DashboardLayout>
  );
}

function CollectionDatasetPicker({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (datasets: DatasetWithCollections[]) => void;
}) {
  const search = useDatasetSearch({ scope: { kind: "all" } });

  return (
    <AddDatasetsModal
      isVisible
      onClose={onClose}
      search={search}
      onRecordsSelected={onAdd}
    />
  );
}
