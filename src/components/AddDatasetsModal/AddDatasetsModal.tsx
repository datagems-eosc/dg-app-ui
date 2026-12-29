"use client";

import { Button } from "@ui/Button";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Dataset } from "@/data/dataset";
import type { useDatasetSearch } from "@/hooks/useDatasetSearch";
import { useModalFocus } from "@/hooks/useModalFocus";
import { logDebug } from "@/lib/logger";
import Browse from "../Browse";

type AddDatasetsModalProps = {
  isVisible: boolean;
  onClose: () => void;
  selectsForChat?: boolean;
  pending?: boolean;
  retryLoad?: () => void;
} & (
  | {
      datasets: Dataset[];
      search?: never;
      onSelectedDatasetsChange: (selectedDatasets: string[]) => void;
    }
  | {
      search: ReturnType<typeof useDatasetSearch>;
      onRecordsSelected: (
        selectedDatasets: Dataset[],
      ) => void | Promise<string[]>;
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

  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const handleAddSelected = async () => {
    if (saving || props.pending) return;
    logDebug("Datasets added from modal", {
      count: selectedCount,
    });
    if (props.search) {
      setSaving(true);
      try {
        const unresolved = await props.onRecordsSelected(selectedRecords);
        if (unresolved?.length) {
          setFailed(true);
          handleSelectionChange(unresolved);
          return;
        }
      } finally {
        setSaving(false);
      }
    } else props.onSelectedDatasetsChange(selectedIds);
    onClose();
  };

  const handleClose = () => {
    if (saving) return;
    setFailed(false);
    setSelection(new Map());
    onClose();
  };

  const ref = useRef<HTMLDivElement>(null);
  useModalFocus({
    active: isVisible,
    containerRef: ref,
    onEscape: handleClose,
  });
  if (!isVisible) return null;

  return (
    <div className="fixed inset-0 bg-gray-900/60 z-50 flex items-center justify-center p-4">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Add datasets"
        tabIndex={-1}
        className={`bg-white rounded-lg w-full max-w-6xl max-h-[90vh] flex flex-col shadow-2xl ${selectsForChat ? "" : "h-[90vh]"}`}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 sm:px-6 border-b border-gray-200">
          <div>
            <h2 className="text-H2-20-semibold text-gray-900">Add Datasets</h2>
            <p className="text-descriptions-12-regular text-gray-600 mt-1">
              Select datasets to add to your collection
            </p>
          </div>
          <button
            disabled={saving}
            onClick={handleClose}
            className="p-2 hover:bg-gray-100 rounded-md transition-colors"
          >
            <span className="sr-only">Close</span>
            <X className="w-5 h-5 text-icon" />
          </button>
        </div>

        {/* Modal Content */}
        <div
          className={
            selectsForChat
              ? "flex-1 overflow-y-auto p-6"
              : "flex-1 overflow-y-auto"
          }
        >
          <Browse
            {...search}
            datasets={datasets}
            title=""
            subtitle=""
            selectedDatasets={selectedIds}
            onSelectedDatasetsChange={(ids) => {
              if (!saving) {
                setFailed(false);
                handleSelectionChange(ids);
              }
            }}
            isModal={true}
            selectsForChat={selectsForChat}
          />
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap justify-end p-4 sm:px-6 border-t border-gray-200 gap-3">
          {failed && (
            <p
              role="status"
              className="flex-1 self-center basis-48 text-sm text-red-700 max-h-16 overflow-auto wrap-anywhere"
            >
              Couldn’t add {selectedRecords.map((r) => r.title).join(", ")}
            </p>
          )}
          <Button variant="outline" disabled={saving} onClick={handleClose}>
            {failed ? "Close" : "Cancel"}
          </Button>
          {props.retryLoad ? (
            <Button onClick={props.retryLoad} disabled={props.pending}>
              Retry loading datasets
            </Button>
          ) : (
            <Button
              onClick={handleAddSelected}
              disabled={
                saving ||
                props.pending ||
                selectedCount === 0 ||
                search?.isLoading
              }
            >
              {saving
                ? "Adding…"
                : failed
                  ? "Try again"
                  : `Add Selected (${selectedCount})`}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
