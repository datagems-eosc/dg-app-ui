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
  alreadyInChat?: readonly string[];
  pending?: boolean;
  retryLoad?: () => void;
  search: ReturnType<typeof useDatasetSearch>;
  onRecordsSelected: (selectedDatasets: Dataset[]) => void | Promise<string[]>;
};

export default function AddDatasetsModal({
  isVisible,
  onClose,
  search,
  onRecordsSelected,
  alreadyInChat,
  pending = false,
  retryLoad,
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

  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const handleAddSelected = async () => {
    if (saving || pending) return;
    logDebug("Datasets added from modal", {
      count: selectedCount,
    });
    setSaving(true);
    try {
      const unresolved = await onRecordsSelected(selection);
      if (unresolved?.length) {
        setFailed(true);
        handleSelectionChange(unresolved);
        return;
      }
    } finally {
      setSaving(false);
    }
    onClose();
  };

  const handleClose = () => {
    if (saving) return;
    setFailed(false);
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
        className="bg-white rounded-lg w-full max-w-6xl h-[90vh] max-h-[90vh] flex flex-col shadow-2xl focus:outline-none"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 sm:px-6 border-b border-gray-200">
          <div>
            <h2 className="text-H2-20-semibold text-gray-900">Add Datasets</h2>
            <p className="text-descriptions-12-regular text-gray-600 mt-1">
              Select datasets to add to{" "}
              {addsToChat ? "this chat" : "your collection"}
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
        <div className="flex-1 overflow-y-auto">
          <Browse
            {...search}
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
            selectsForChat={addsToChat}
            alreadyInChat={alreadyInChat}
            onRetry={addsToChat ? search.reload : undefined}
          />
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap justify-end p-4 sm:px-6 border-t border-gray-200 gap-3">
          {failed && (
            <p
              role="status"
              className="flex-1 self-center basis-48 text-sm text-red-700 max-h-16 overflow-auto wrap-anywhere"
            >
              Couldn’t add {selection.map((r) => r.title).join(", ")}
            </p>
          )}
          <Button variant="outline" disabled={saving} onClick={handleClose}>
            {failed ? "Close" : "Cancel"}
          </Button>
          {retryLoad ? (
            <Button onClick={retryLoad} disabled={pending}>
              Retry loading datasets
            </Button>
          ) : (
            <Button
              onClick={handleAddSelected}
              disabled={
                saving || pending || selectedCount === 0 || isListLoading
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
