"use client";

import { Button } from "@ui/Button";
import MissingDatasetItem from "@ui/datasets/MissingDatasetItem";
import SelectedDatasetItem from "@ui/datasets/SelectedDatasetItem";
import { NoData } from "@ui/NoData";
import {
  ArrowUp,
  Bot,
  ChevronDown,
  ChevronUp,
  Database,
  PackagePlus,
  Plus,
  X,
} from "lucide-react";
import React from "react";
import type { DatasetPackage } from "@/data/package";
import type { DatasetUnion } from "@/types/datasets";
import styles from "./SelectedDatasetsPanel.module.scss";

interface SelectedDatasetsPanelProps {
  selectedDatasetIds: string[];
  datasets: DatasetUnion[];
  onRemoveDataset: (id: string) => void;
  onAddToCollection?: () => void;
  onChatWithData?: () => void;
  chatLabel?: string;
  onClose?: () => void;
  closeButtonRef?: React.Ref<HTMLButtonElement>;
  selectedDatasetNamesMap?: Record<string, string>;
  hideRemoveDataset?: boolean;
  isRemoveDisabled?: boolean;
  customHeaderTitle?: string;
  onDeselectAll?: () => void;
  onAddDatasets?: () => void;
  isAddDisabled?: boolean;
  selectedPackageIds?: string[];
  packages?: DatasetPackage[];
  notice?: React.ReactNode;
  packageDatasets?: DatasetUnion[];
}

export default function SelectedDatasetsPanel({
  selectedDatasetIds,
  datasets,
  onRemoveDataset,
  onAddToCollection,
  onChatWithData,
  chatLabel = "Chat with your data",
  onClose,
  closeButtonRef,
  selectedDatasetNamesMap = {},
  hideRemoveDataset = false,
  isRemoveDisabled = false,
  customHeaderTitle,
  onDeselectAll,
  onAddDatasets,
  isAddDisabled = false,
  selectedPackageIds = [],
  packages = [],
  notice,
  packageDatasets = [],
}: SelectedDatasetsPanelProps) {
  const [expandedDatasets, setExpandedDatasets] = React.useState<string[]>([]);
  const [expandedPackages, setExpandedPackages] = React.useState<string[]>([]);

  const selectedDatasets = datasets.filter((dataset) =>
    selectedDatasetIds.includes(dataset.id),
  );
  const missingDatasetIds = selectedDatasetIds.filter(
    (id) => !selectedDatasets.some((ds) => ds.id === id),
  );
  const selectedPackages = packages.filter((p) =>
    selectedPackageIds.includes(p.id),
  );
  const isEmpty =
    selectedDatasetIds.length === 0 && selectedPackages.length === 0;

  const toggleExpanded = (datasetId: string) => {
    setExpandedDatasets((prev) =>
      prev.includes(datasetId)
        ? prev.filter((id) => id !== datasetId)
        : [...prev, datasetId],
    );
  };

  const togglePackageExpanded = (packageId: string) => {
    setExpandedPackages((prev) =>
      prev.includes(packageId)
        ? prev.filter((id) => id !== packageId)
        : [...prev, packageId],
    );
  };

  return (
    <div className="h-full w-full bg-white border-l border-gray-200 shadow-lg flex flex-col">
      {/* Header */}
      <div className="sticky top-0 bg-white border-b border-gray-200 px-4 py-5.25">
        <div className="flex items-center justify-between">
          <h2 className="text-H6-18-semibold text-slate-850">
            {customHeaderTitle ||
              `Selected Datasets (${selectedDatasetIds.length})`}
          </h2>
          <div className="flex items-center gap-2">
            {/* Close Panel button */}
            {onClose && (
              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                aria-label="Close panel"
                className="p-1 hover:bg-slate-75 rounded-sm transition-colors"
              >
                <X className="w-5 h-5 text-icon" />
              </button>
            )}
          </div>
        </div>
        <div role="status" className={notice == null ? undefined : "mt-3"}>
          {notice}
        </div>
      </div>

      {/* Selected Datasets List (scrollable area) */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {isEmpty ? (
          <NoData
            icon={Database}
            title="Your selected datasets will appear here"
            description="Choose some first"
          />
        ) : (
          <>
            {selectedPackages.map((pkg) => {
              const isPkgExpanded = expandedPackages.includes(pkg.id);
              const pkgDatasets = packageDatasets.filter((d) =>
                pkg.datasetIds.includes(d.id),
              );

              return (
                <div key={pkg.id} className={styles.packageSection}>
                  <button
                    type="button"
                    onClick={() => togglePackageExpanded(pkg.id)}
                    className={styles.packageHeader}
                    aria-expanded={isPkgExpanded}
                  >
                    <div className={styles.packageTitleRow}>
                      <span className={styles.packageTitle}>{pkg.title}</span>
                      {isPkgExpanded ? (
                        <ChevronUp
                          className={`${styles.packageChevron} w-5 h-5`}
                          aria-hidden
                        />
                      ) : (
                        <ChevronDown
                          className={`${styles.packageChevron} w-5 h-5`}
                          aria-hidden
                        />
                      )}
                    </div>
                    <span className={styles.packageChip}>
                      {pkg.datasetIds.length}{" "}
                      {pkg.datasetIds.length === 1 ? "dataset" : "datasets"}
                    </span>
                  </button>
                  {isPkgExpanded && (
                    <div className={styles.packageContent}>
                      <div className={styles.packageList}>
                        {pkgDatasets.map((dataset) => {
                          const previewKey = `${pkg.id}:${dataset.id}`;
                          return (
                            <SelectedDatasetItem
                              key={dataset.id}
                              dataset={dataset}
                              isExpanded={expandedDatasets.includes(previewKey)}
                              onToggleExpanded={() =>
                                toggleExpanded(previewKey)
                              }
                              onRemoveDataset={onRemoveDataset}
                              hideRemoveDataset
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {selectedDatasets.map((dataset) => {
              const isExpanded = expandedDatasets.includes(dataset.id);
              return (
                <SelectedDatasetItem
                  key={dataset.id}
                  dataset={dataset}
                  isExpanded={isExpanded}
                  onToggleExpanded={toggleExpanded}
                  onRemoveDataset={onRemoveDataset}
                  hideRemoveDataset={hideRemoveDataset}
                  removeDisabled={isRemoveDisabled}
                />
              );
            })}
            {missingDatasetIds.map((id) => (
              <MissingDatasetItem
                key={id}
                id={id}
                displayName={selectedDatasetNamesMap[id] || id}
                onRemoveDataset={onRemoveDataset}
                hideRemoveDataset={hideRemoveDataset || isRemoveDisabled}
              />
            ))}
          </>
        )}
      </div>

      {(onDeselectAll ||
        onChatWithData ||
        onAddToCollection ||
        onAddDatasets) && (
        <div className="p-4 bg-white flex-shrink-0">
          <div className="flex flex-col gap-4">
            {onChatWithData && (
              <Button
                disabled={selectedDatasetIds.length === 0}
                variant="primary"
                className="flex-1 flex items-center gap-2"
                onClick={onChatWithData}
              >
                <Bot
                  className={`w-4 h-4 !stroke-icon ${
                    selectedDatasetIds.length === 0 ? "!stroke-slate-350" : ""
                  }`}
                />
                {chatLabel}
              </Button>
            )}
            {onAddToCollection && (
              <Button
                disabled={selectedDatasetIds.length === 0}
                variant="primary"
                className="flex-1 flex items-center gap-2"
                onClick={onAddToCollection}
              >
                <PackagePlus
                  className={`w-4 h-4 !stroke-icon ${
                    selectedDatasetIds.length === 0 ? "!stroke-slate-350" : ""
                  }`}
                />
                Add to collection
              </Button>
            )}
            {onAddDatasets && (
              <Button
                disabled={isAddDisabled}
                disabledTone="dark"
                variant="primary"
                className="flex-1 flex items-center gap-2"
                onClick={onAddDatasets}
              >
                <Plus
                  className={`w-4 h-4 !stroke-icon ${
                    isAddDisabled ? "!stroke-white/60" : ""
                  }`}
                />
                Add datasets
              </Button>
            )}
            {onDeselectAll && (
              <Button
                disabled={isEmpty || isRemoveDisabled}
                variant="outline"
                className="flex-1"
                onClick={onDeselectAll}
              >
                <ArrowUp
                  className={`w-4 h-4 !stroke-icon transform -rotate-45 mr-1 ${
                    isEmpty ? "!stroke-slate-350" : ""
                  }`}
                />
                Deselect All
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
