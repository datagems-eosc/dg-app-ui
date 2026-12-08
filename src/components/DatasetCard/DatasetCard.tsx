"use client";

import { Button } from "@ui/Button";
import { Chip } from "@ui/Chip";
import Markdown from "@ui/Markdown";
import { SmartSearchMatchItem } from "@ui/SmartSearchMatchItem";
import { Tooltip } from "@ui/Tooltip";
import {
  CalendarCheck2,
  Check,
  ChevronDown,
  ChevronUp,
  FileCheck,
  HardDrive,
  PackageCheck,
  PackagePlus,
  Star,
  X,
} from "lucide-react";
import type React from "react";
import { useEffect, useId, useMemo, useState } from "react";
import {
  getDisplayCollectionName,
  getDisplayCollections,
} from "@/config/collectionConstants";
import { useDataset } from "@/contexts/DatasetContext";
import type {
  Dataset,
  DatasetPlus,
  DatasetWithCollections,
} from "@/data/dataset";
import { logDebug, logError } from "@/lib/logger";
import { formatFileSize } from "@/lib/utils";

interface Collection {
  id?: string;
  name: string;
}

function hasCollections(
  dataset: Dataset | (Dataset & { collections?: unknown }),
): dataset is Dataset & { collections: Collection[] } {
  const maybeCollections = (dataset as { collections?: unknown }).collections;
  return (
    Array.isArray(maybeCollections) &&
    maybeCollections.every(
      (col: unknown) => col && typeof col === "object" && "name" in col,
    )
  );
}

type DatasetCardData = Dataset | DatasetPlus | DatasetWithCollections;

// Helper to get dataset name from either mock or API dataset
function getDatasetName(dataset: unknown): string {
  if (typeof dataset === "object" && dataset !== null) {
    const obj = dataset as Record<string, unknown>;
    if (typeof obj.title === "string" && obj.title) return obj.title;
    if (typeof obj.name === "string" && obj.name) return obj.name;
  }
  return "Unknown Dataset";
}

function getMimeTypeName(mimeType?: string): string {
  if (!mimeType) return "-";
  const parts = mimeType.split("/");
  return parts.length > 1 ? parts[1] : parts[0];
}

// Helper to format datePublished
function formatDatePublished(datePublished?: string): string {
  if (!datePublished) return "N/A";
  try {
    const date = new Date(datePublished);
    if (Number.isNaN(date.getTime())) return "N/A";
    return date.toISOString().split("T")[0]; // Returns YYYY-MM-DD format
  } catch {
    return "N/A";
  }
}

interface DatasetCardProps {
  dataset: DatasetCardData;
  onClick?: () => void;
  isSelected?: boolean;
  isMultiSelected?: boolean;
  onSelect?: (isSelected: boolean) => void;
  showSelectButton?: boolean;
  isEditMode?: boolean;
  onRemove?: () => void;
  viewMode?: "grid" | "list";
  onAddToCollection?: (dataset: Dataset) => void;
  showAddButton?: boolean; // NEW PROP
  /** On the list to add to a collection: Add reads "Added" and takes it off. */
  isAddedToCollection?: boolean;
  hasSidePanelOpen?: boolean; // NEW PROP to indicate if side panels are open
  isSmartSearchEnabled?: boolean; // NEW PROP for smart search functionality
  defaultExpanded?: boolean; // TEMP: opens card by default in smart test mode
  /** When set, Select is disabled and this says why (CS-02). */
  selectDisabledReason?: string;
}

export default function DatasetCard({
  dataset,
  onClick,
  isSelected = false,
  isMultiSelected = false,
  onSelect,
  showSelectButton = false,
  isEditMode = false,
  onRemove,
  viewMode = "grid",
  onAddToCollection,
  showAddButton = true, // default true for backward compatibility
  isAddedToCollection = false,
  hasSidePanelOpen = false, // NEW PROP to indicate if side panels are open
  isSmartSearchEnabled = false, // NEW PROP for smart search functionality
  defaultExpanded = false,
  selectDisabledReason,
}: DatasetCardProps) {
  const selectReasonId = useId();
  const { toggleFavorite, isFavorite } = useDataset();
  const isStarred = isFavorite(dataset.id);
  const isListMode = viewMode === "list";
  const [isFavoriteLoading, setIsFavoriteLoading] = useState(false);
  const [shouldStackFooter, setShouldStackFooter] = useState(false);
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);

  const displayCollections = useMemo(
    () =>
      hasCollections(dataset) ? getDisplayCollections(dataset.collections) : [],
    [dataset],
  );

  // Check if we should stack the footer (side panel open + small screen)
  useEffect(() => {
    const checkScreenSize = () => {
      const isSmallScreen = window.innerWidth <= 1440;
      setShouldStackFooter(!isListMode && hasSidePanelOpen && isSmallScreen);
    };

    checkScreenSize();
    window.addEventListener("resize", checkScreenSize);
    return () => window.removeEventListener("resize", checkScreenSize);
  }, [hasSidePanelOpen, isListMode]);

  const handleStarClick = async (e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent card click when starring
    try {
      setIsFavoriteLoading(true);
      await toggleFavorite(dataset.id);
    } catch (error) {
      logError("Failed to modify favorites", error);
    } finally {
      setIsFavoriteLoading(false);
    }
  };

  const handleSelectClick = (e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent card click when selecting
    if (onSelect) {
      onSelect(!isMultiSelected);
    }
  };

  const handleRemoveClick = (e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent card click when removing
    if (onRemove) {
      onRemove();
    }
  };

  const handleAddToCollectionClick = (e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent card click when adding to collection
    if (onAddToCollection) {
      onAddToCollection(dataset);
    }
  };

  const handleExpandClick = (e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent card click when expanding
    setIsExpanded(!isExpanded);
  };

  return (
    <div
      className={`rounded-2xl border-1 hover:shadow-md transition-all cursor-pointer relative p-5 h-fit ${
        isSmartSearchEnabled && !isListMode && hasSidePanelOpen
          ? "min-h-[280px]"
          : ""
      } ${
        isSelected
          ? "border-blue-650 shadow-s2 bg-blue-75"
          : isMultiSelected
            ? "border-blue-650 shadow-s2 bg-blue-75"
            : "border-slate-200 bg-white"
      }`}
      onClick={onClick}
    >
      {/* Edit mode remove button */}
      {isEditMode && onRemove && (
        <Tooltip content="Remove from collection" position="top" delay={300}>
          <button
            onClick={handleRemoveClick}
            className="absolute top-2 right-2 p-1 bg-red-100 hover:bg-red-200 rounded-full text-red-600 hover:text-red-700 transition-colors z-10"
          >
            <X className="w-4 h-4 text-icon" />
          </button>
        </Tooltip>
      )}

      {/* Header with title and star */}
      <div className="flex items-start justify-between mb-4">
        <div className="flex-1">
          <h2 className="text-H6-18-semibold text-slate-850 mb-3 line-clamp-1">
            {getDatasetName(dataset)}
          </h2>
          <div className="flex items-center gap-1 flex-wrap">
            {displayCollections.map((col) => (
              <Chip key={col.id || col.name} color="grey" size="sm">
                {getDisplayCollectionName(col)}
              </Chip>
            ))}
            <Chip color="success" size="sm">
              {dataset.license || "No License"}
            </Chip>
            {/* Smart search match chip - only show in chips row for grid layout */}
            {isSmartSearchEnabled &&
              "maxSimilarity" in dataset &&
              !isListMode && (
                <Chip
                  color="smart-search"
                  variant="outline"
                  size="sm"
                  className="h-6 text-descriptions-12-medium tracking-1p flex-shrink-0"
                >
                  <Check className="w-3 h-3 mr-1" />
                  {dataset.maxSimilarity?.toFixed(2)} % Match
                </Chip>
              )}
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {/* Smart search match chip - show on right side for list layout */}
          {isSmartSearchEnabled && "maxSimilarity" in dataset && isListMode && (
            <Chip
              color="smart-search"
              variant="outline"
              size="sm"
              className="h-6 text-descriptions-12-medium tracking-1p"
            >
              <Check className="w-3 h-3 mr-1" />
              {dataset.maxSimilarity?.toFixed(2)} % Match
            </Chip>
          )}
          {!isEditMode && (
            <button
              onClick={handleStarClick}
              disabled={isFavoriteLoading}
              aria-label={
                isStarred ? "Remove from favorites" : "Add to favorites"
              }
              className={`flex-shrink-0 p-1.5 rounded transition-colors ${
                isFavoriteLoading
                  ? "opacity-50 cursor-not-allowed"
                  : "hover:bg-slate-75"
              }`}
            >
              {isFavoriteLoading ? (
                <div className="w-5 h-5 animate-spin rounded-full border-2 border-gray-300 border-t-blue-600"></div>
              ) : (
                <Star
                  className={`w-5 h-5 ${
                    isStarred ? "fill-amber-200 text-amber-400" : "text-icon"
                  }`}
                />
              )}
            </button>
          )}
          {/* Expand arrow for smart search */}
          {isSmartSearchEnabled && (
            <button
              onClick={handleExpandClick}
              className="flex-shrink-0 p-1.5 rounded transition-colors hover:bg-slate-75 cursor-pointer"
            >
              {isExpanded ? (
                <ChevronUp className="w-4 h-4 text-icon" />
              ) : (
                <ChevronDown className="w-4 h-4 text-icon" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Description */}
      <Markdown
        variant="compact"
        className="text-body-14-regular text-gray-650 mb-4 line-clamp-2 break-words"
        content={dataset.description}
      />

      {/* Smart search expanded content */}
      {isSmartSearchEnabled &&
        isExpanded &&
        (() => {
          type SmartSearchHit = {
            number: number;
            text: string;
            similarity: number;
          };
          const hits: SmartSearchHit[] = Array.isArray((dataset as any).hits)
            ? (dataset as any).hits.filter(Boolean).map((h: any) => ({
                number: typeof h.number === "number" ? h.number : 0,
                text:
                  typeof h.text === "string" ? h.text : String(h.text ?? ""),
                similarity: typeof h.similarity === "number" ? h.similarity : 0,
              }))
            : [];
          if (hits.length === 0) return null;
          return (
            <div className="mb-4">
              {hits.map((match, index) => (
                <SmartSearchMatchItem
                  key={match.number}
                  number={match.number}
                  description={match.text}
                  matchPercentage={match.similarity.toFixed(2)}
                  isLast={index === hits.length - 1}
                />
              ))}
            </div>
          );
        })()}

      {/* Footer with action buttons and metadata */}
      <div
        className={
          shouldStackFooter
            ? "flex flex-col gap-2"
            : "flex flex-col-reverse sm:flex-row items-start sm:items-center justify-between gap-4 sm:gap-2"
        }
      >
        {/* Action buttons */}
        {!isEditMode && (
          <div className="flex items-center gap-2">
            {showSelectButton &&
              onSelect &&
              (selectDisabledReason && !isMultiSelected ? (
                // A disabled button gets no pointer events, so the tooltip
                // wraps it; the reason is also its accessible description.
                // A tap on it must not reach the card and open the dataset.
                <Tooltip content={selectDisabledReason} position="top">
                  <span
                    data-testid="select-disabled-reason"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      variant="outline"
                      size="sm"
                      disabled
                      aria-describedby={selectReasonId}
                    >
                      Select
                    </Button>
                    <span id={selectReasonId} className="sr-only">
                      {selectDisabledReason}
                    </span>
                  </span>
                </Tooltip>
              ) : (
                <Button variant="outline" size="sm" onClick={handleSelectClick}>
                  {isMultiSelected ? "Deselect" : "Select"}
                </Button>
              ))}
            {showAddButton && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleAddToCollectionClick}
              >
                {isAddedToCollection ? (
                  <PackageCheck className="w-4 h-4 mr-1 text-icon" />
                ) : (
                  <PackagePlus className="w-4 h-4 mr-1 text-icon" />
                )}
                {isAddedToCollection ? "Added" : "Add"}
              </Button>
            )}
          </div>
        )}

        {/* Metadata */}
        <div
          className={
            shouldStackFooter
              ? "flex items-center text-descriptions-12-regular text-gray-500 mt-2 justify-end"
              : "flex items-center justify-between text-descriptions-12-regular text-gray-500"
          }
        >
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <FileCheck className="w-3 h-3 text-icon" />
              <span className="text-descriptions-12-regular text-gray-650 tracking-1p uppercase">
                {getMimeTypeName(dataset.mimeType)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <HardDrive className="w-3 h-3 text-icon" />
              <span className="text-descriptions-12-regular text-gray-650 tracking-1p">
                {formatFileSize(dataset.size)}
              </span>
            </div>
            {isListMode && (
              <div className="flex items-center gap-2">
                <CalendarCheck2 className="w-3 h-3 text-icon" />
                <span className="text-descriptions-12-regular text-gray-650 tracking-1p">
                  {formatDatePublished(dataset.datePublished)}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
