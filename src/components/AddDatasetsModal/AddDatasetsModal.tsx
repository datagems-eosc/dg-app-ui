"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Dataset } from "@/data/dataset";
import type { useDatasetSearch } from "@/hooks/useDatasetSearch";
import { useModalFocus } from "@/hooks/useModalFocus";
import { logDebug } from "@/lib/logger";
import Browse from "../Browse";

type DatasetSearch = ReturnType<typeof useDatasetSearch>;
type DatasetListSearch = Omit<DatasetSearch, "onSmartSearchToggle"> &
  Partial<Pick<DatasetSearch, "onSmartSearchToggle">>;

type AddDatasetsModalProps = {
  isVisible: boolean;
  onClose: () => void;
  alreadyInChat?: readonly string[];
  isAddDisabled?: boolean;
  search: DatasetListSearch;
  onRecordsSelected: (selectedDatasets: Dataset[]) => void;
};

export default function AddDatasetsModal({
  isVisible,
  onClose,
  search,
  onRecordsSelected,
  alreadyInChat,
  isAddDisabled = false,
}: AddDatasetsModalProps) {
  const { datasets } = search;
  const addsToChat = alreadyInChat !== undefined;
  const [picks, setPicks] = useState<Dataset[]>([]);

  // Reset modal state when it opens
  useEffect(() => {
    if (isVisible) {
      setPicks([]);
    }
  }, [isVisible]);

  const selection = picks.filter(({ id }) => !alreadyInChat?.includes(id));
  const selectedIds = selection.map(({ id }) => id);
  const selectedCount = selection.length;

  const handleSelectionChange = (ids: string[]) => {
    const recordsById = new Map(
      [...selection, ...datasets].map((dataset) => [dataset.id, dataset]),
    );
    setPicks(ids.flatMap((id) => recordsById.get(id) ?? []));
  };

  const handleAddSelected = () => {
    logDebug("Datasets added from modal", {
      count: selectedCount,
    });
    onRecordsSelected(selection);
    onClose();
  };

  const handleClose = () => {
    setPicks([]);
    onClose();
  };

  const containerRef = useRef<HTMLDivElement>(null);
  useModalFocus({ active: isVisible, containerRef, onEscape: handleClose });

  const { isLoading: isListLoading, isLoadingMore } = search;
  const isListReplaced = isListLoading || isLoadingMore;
  useEffect(() => {
    const isFocusLost = document.activeElement === document.body;
    if (isVisible && isFocusLost) {
      containerRef.current?.focus();
    }
  }, [isVisible, isListReplaced]);

  if (!isVisible) return null;

  return (
    <div className="fixed inset-0 bg-gray-900/60 z-50 flex items-center justify-center p-4">
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Add datasets"
        tabIndex={-1}
        className={`bg-white rounded-lg w-full max-w-6xl max-h-[90vh] flex flex-col shadow-2xl focus:outline-none ${addsToChat ? "h-[90vh]" : ""}`}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200">
          <div>
            <h2 className="text-H2-20-semibold text-gray-900">Add Datasets</h2>
            <p className="text-descriptions-12-regular text-gray-600 mt-1">
              Select datasets to add to{" "}
              {addsToChat ? "this chat" : "your collection"}
            </p>
          </div>
          <button
            onClick={handleClose}
            className="p-2 hover:bg-gray-100 rounded-md transition-colors"
          >
            <span className="sr-only">Close</span>
            <X className="w-5 h-5 text-icon" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="flex-1 overflow-y-auto p-6">
          <Browse
            {...search}
            title=""
            subtitle=""
            showSelectAll={true}
            selectedDatasets={selectedIds}
            onSelectedDatasetsChange={handleSelectionChange}
            isModal={true}
            selectsForChat={addsToChat}
            alreadyInChat={alreadyInChat}
            onRetry={addsToChat ? search.reload : undefined}
            showAddButton={!addsToChat}
          />
        </div>

        {/* Modal Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between p-6 border-t border-gray-200 gap-4">
          <div className="text-descriptions-12-regular text-gray-600">
            {selectedCount} dataset{selectedCount !== 1 ? "s" : ""} selected
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <button
              onClick={handleClose}
              className="px-4 py-2 text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleAddSelected}
              disabled={selectedCount === 0 || isListLoading || isAddDisabled}
              className="px-4 py-2 bg-blue-500 text-white rounded-md hover:bg-blue-600 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
            >
              Add Selected ({selectedCount})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
