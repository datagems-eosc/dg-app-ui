"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Dataset } from "@/data/dataset";
import type { useDatasetSearch } from "@/hooks/useDatasetSearch";
import { logDebug } from "@/lib/logger";
import Browse from "../Browse";

type AddDatasetsModalProps = {
  isVisible: boolean;
  onClose: () => void;
  selectsForChat?: boolean;
} & (
  | {
      datasets: Dataset[];
      search?: never;
      onSelectedDatasetsChange: (selectedDatasets: string[]) => void;
    }
  | {
      search: ReturnType<typeof useDatasetSearch>;
      onRecordsSelected: (selectedDatasets: Dataset[]) => void;
    }
);

export default function AddDatasetsModal(props: AddDatasetsModalProps) {
  const { isVisible, onClose, search, selectsForChat = true } = props;
  const datasets = props.search ? props.search.datasets : props.datasets;
  const [selection, setSelection] = useState<Map<string, Dataset | undefined>>(
    () => new Map(),
  );

  // Reset modal state when it opens
  useEffect(() => {
    if (isVisible) {
      setSelection(new Map());
    }
  }, [isVisible]);

  const selectedIds = [...selection.keys()];
  const selectedRecords = [...selection.values()].filter(
    (dataset) => dataset !== undefined,
  );
  const selectedCount = search ? selectedRecords.length : selectedIds.length;

  const handleSelectionChange = (ids: string[]) => {
    const recordsById = new Map(
      datasets.map((dataset) => [dataset.id, dataset]),
    );
    setSelection(
      (previous) =>
        new Map(ids.map((id) => [id, recordsById.get(id) ?? previous.get(id)])),
    );
  };

  const handleAddSelected = () => {
    logDebug("Datasets added from modal", {
      count: selectedCount,
    });
    if (props.search) props.onRecordsSelected(selectedRecords);
    else props.onSelectedDatasetsChange(selectedIds);
    onClose();
  };

  const handleClose = () => {
    setSelection(new Map());
    onClose();
  };

  if (!isVisible) return null;

  return (
    <div className="fixed inset-0 bg-gray-900/60 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-lg w-full max-w-6xl max-h-[90vh] flex flex-col shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200">
          <div>
            <h2 className="text-H2-20-semibold text-gray-900">Add Datasets</h2>
            <p className="text-descriptions-12-regular text-gray-600 mt-1">
              Select datasets to add to your collection
            </p>
          </div>
          <button
            onClick={handleClose}
            className="p-2 hover:bg-gray-100 rounded-md transition-colors"
          >
            <X className="w-5 h-5 text-icon" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="flex-1 overflow-y-auto p-6">
          <Browse
            {...search}
            datasets={datasets}
            title=""
            subtitle=""
            showSelectAll={true}
            selectedDatasets={selectedIds}
            onSelectedDatasetsChange={handleSelectionChange}
            isModal={true}
            selectsForChat={selectsForChat}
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
              disabled={selectedCount === 0 || search?.isLoading}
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
