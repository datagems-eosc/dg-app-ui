"use client";

import { Search } from "@ui/Search";
import {
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  Database,
  Filter,
  Grid2X2,
  ListChecks,
  MoreHorizontal,
  PackagePlus,
  Pencil,
  Search as SearchIcon,
  Trash2,
} from "lucide-react";
import type React from "react";
import { useEffect, useId, useMemo, useState } from "react";

type Collection = { id: string; name: string };
type DatasetWithCollections = Dataset & { collections?: Collection[] };

import { Button } from "@ui/Button";
import DatasetCardSkeleton from "@ui/datasets/DatasetCardSkeleton";
import { ErrorMessage } from "@ui/ErrorMessage";
import { InlineNotice } from "@ui/Notice";
import SmartSearch from "@ui/SmartSearch";
import SmartSearchExamples from "@ui/SmartSearchExamples";
import Switch from "@ui/Switch";
import { WorkingStatus } from "@ui/WorkingStatus";
import { useRouter } from "next/navigation";
import { UI_CONSTANTS } from "@/config/uiConstants";
import { useFeatureFlag } from "@/contexts/FeatureFlagsContext";
import type { Dataset } from "@/data/dataset";
import { mockDatasets } from "@/data/dataset";
import { filterPackagesBySearchTerm, mockPackages } from "@/data/package";
import { useApi } from "@/hooks/useApi";
import { useDatasetVocabularies } from "@/hooks/useDatasetVocabularies";
import { useGlobalPermissions } from "@/hooks/useGlobalPermissions";
import {
  CHAT_SELECT_DISABLED_REASON,
  canChatWithDataset,
} from "@/lib/chatSelection/permission";
import { dropNotice } from "@/lib/chatSelection/resolve";
import type { ShownError } from "@/lib/gatewayError";
import { getNavigationUrl } from "@/lib/utils";
import {
  type FilterState,
  getDefaultFilters,
  hasFilters,
  SORTING_OPTIONS,
} from "../../config/filterOptions";
import CreateCollectionModal from "../CreateCollectionModal";
import DatasetCard from "../DatasetCard";
import FilterModal from "../FilterModal";
import PackageCarousel from "../PackageCarousel";
import SelectedDatasetsPanel from "../SelectedDatasetsPanel";
import SortingDropdown from "../SortingDropdown";
import ActiveFilters from "./ActiveFilters";
import { useDatasetSearchExamples } from "./useDatasetSearchExamples";

const SMART_SEARCH_STATUS = [
  "Searching inside the data",
  "Still searching",
] as const;

interface BrowseProps {
  datasets: DatasetWithCollections[];
  title: string;
  subtitle: string;
  collectionHeader?: {
    heading: React.ReactNode;
    actions: React.ReactNode;
    chatAction?: React.ReactNode;
    hasUnavailable?: boolean;
    editing?: boolean;
  };
  selectedDatasets?: string[];
  onSelectedDatasetsChange?: (selected: string[]) => void;
  showSelectedPanel?: boolean;
  onCloseSidebar?: () => void;
  onReopenSidebar?: () => void;
  onChatWithData?: () => void;
  isModal?: boolean;
  alreadyInChat?: readonly string[];
  onRetry?: () => void;
  selectsForChat?: boolean;
  onRemoveDataset?: (datasetId: string) => void;
  onEditDataset?: (id: string) => void;
  onBulkRemoveDatasets?: (datasetIds: string[]) => Promise<void> | void;
  showAddButton?: boolean; // NEW PROP
  showSearchAndFilters?: boolean; // NEW PROP
  /**
   * The current value of the search input (controlled from parent).
   */
  searchTerm?: string;
  /**
   * Handler for when the search input changes (controlled from parent).
   */
  onSearchTermChange?: (value: string) => void;
  /**
   * Handler for when the search is submitted (Enter or button click).
   */
  onSearchTermSubmit?: (searchValue?: string) => void;
  /**
   * The search the shown results belong to (the last submitted text).
   */
  appliedSearchTerm?: string;
  /**
   * Loader state for async dataset fetching (from parent).
   */
  isLoading?: boolean;
  /**
   * Error message for async dataset fetching (from parent).
   */
  error?: ShownError | null;
  /**
   * Server total for the current list, when it is larger than what is shown.
   */
  totalCount?: number;
  /**
   * More datasets can be loaded (catalogue paging from parent).
   */
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  /** Shown beside "Load more"; the list already loaded stays. */
  loadMoreError?: ShownError | null;
  /**
   * The current sort value (controlled from parent).
   */
  sortBy?: string;
  /**
   * Handler for when the sort value changes (controlled from parent).
   */
  onSortByChange?: (value: string) => void;
  /**
   * The current filter state (controlled from parent).
   */
  filters?: FilterState;
  onApplyFilters?: (filters: FilterState) => void;
  /**
   * Controlled smart search toggle from parent (DashboardClient)
   */
  isSmartSearchEnabled?: boolean;
  onSmartSearchToggle?: (enabled: boolean) => void;
  selectedPackageIds?: string[];
  onPackageSelect?: (packageId: string) => void;
  onPackageDeselect?: (packageId: string) => void;
  onDeselectAll?: () => void;
  collectionListShownOnly?: boolean;
}

const defaultFilters: FilterState = getDefaultFilters();

/**
 * Browse's datasets carry no supported publication state: the shared mapper
 * leaves it unknown rather than inferring it from the caller's own Browse
 * permission. Access filtering is therefore unavailable, and a stale Access
 * selection is neither applied nor shown as active.
 */
export const ACCESS_FILTER_UNAVAILABLE_MESSAGE =
  "Filtering by public or restricted access isn't available yet.";

// Helper to safely get a string field from an object
function _getApiField(obj: unknown, key: string): string {
  if (
    typeof obj === "object" &&
    obj !== null &&
    key in obj &&
    typeof (obj as Record<string, unknown>)[key] === "string"
  ) {
    return (obj as Record<string, string>)[key];
  }
  return "";
}

export default function Browse(props: BrowseProps) {
  const { sessionPrincipalId } = useApi();
  return <BrowseContent key={sessionPrincipalId} {...props} />;
}

function BrowseContent({
  datasets,
  title,
  subtitle,
  collectionHeader,
  selectedDatasets = [],
  onSelectedDatasetsChange,
  showSelectedPanel = false,
  onCloseSidebar,
  onReopenSidebar,
  onChatWithData,
  isModal = false,
  alreadyInChat,
  onRetry,
  selectsForChat = true,
  onRemoveDataset,
  onEditDataset,
  onBulkRemoveDatasets,
  showAddButton = true, // default true for backward compatibility
  showSearchAndFilters = true, // Default to true
  searchTerm = "",
  onSearchTermChange,
  onSearchTermSubmit,
  appliedSearchTerm = "",
  isLoading = false,
  error = null,
  totalCount,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  loadMoreError = null,
  sortBy = "name-asc",
  onSortByChange,
  onApplyFilters,
  filters: propFilters,
  isSmartSearchEnabled: controlledSmartSearchEnabled,
  onSmartSearchToggle,
  selectedPackageIds = [],
  onPackageSelect,
  onPackageDeselect,
  onDeselectAll,
  collectionListShownOnly = false,
}: BrowseProps) {
  const isChatPicker = alreadyInChat !== undefined;
  const { permissions: globalPermissions } = useGlobalPermissions();
  const canSelect = (dataset: { permissions?: unknown }) =>
    !selectsForChat || canChatWithDataset(dataset, globalPermissions);
  const router = useRouter();
  const [localSelectedDatasets, setLocalSelectedDatasets] =
    useState<string[]>(selectedDatasets);
  const [filters, setFilters] = useState<FilterState>(
    propFilters || defaultFilters,
  );
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "list">("list");
  const [isMounted, setIsMounted] = useState(false);
  const [showCreateCollectionModal, setShowCreateCollectionModal] =
    useState(false);
  const [modalDatasetIds, setModalDatasetIds] = useState<string[]>([]);
  const [collectionList, setCollectionList] = useState<
    DatasetWithCollections[]
  >([]);
  const collectionItems = collectionListShownOnly
    ? collectionList.filter((item) => datasets.some((d) => d.id === item.id))
    : collectionList;
  const collectionDatasets = collectionItems.map((item) => item.id);
  const collectionPanelDatasets = [
    ...datasets,
    ...collectionItems.filter(
      (item) => !datasets.some((d) => d.id === item.id),
    ),
  ];
  const [collectionPanel, setCollectionPanel] = useState<
    "closed" | "entering" | "open" | "closing"
  >("closed");
  const isCollectionPanelOpen =
    collectionPanel === "entering" || collectionPanel === "open";
  const {
    fieldsOfScienceCategories,
    licenses,
    isLoadingFieldsOfScience,
    isLoadingLicenses,
    retryFailed: retryFailedVocabularies,
  } = useDatasetVocabularies();
  const [isPanelAnimating, setIsPanelAnimating] = useState(false);
  const [isPanelClosing, setIsPanelClosing] = useState(false);
  const [showActionsDropdown, setShowActionsDropdown] = useState(false);
  const actionsPanelId = useId();
  const [isMobile, setIsMobile] = useState(false);
  const [isTablet, setIsTablet] = useState(false);
  const [isSmartSearchEnabledLocal, setIsSmartSearchEnabledLocal] =
    useState(false);
  const [isPackageCarouselCollapsed, setIsPackageCarouselCollapsed] =
    useState(false);
  const datasetPackagingEnabled = useFeatureFlag("datasetPackage");
  const isSmartSearchEnabled =
    typeof controlledSmartSearchEnabled === "boolean"
      ? controlledSmartSearchEnabled
      : isSmartSearchEnabledLocal;

  // Handle mobile detection and sidebar state
  useEffect(() => {
    //Remove the last conversation id when not transitioning between conversations
    if (!isChatPicker) sessionStorage.removeItem("lastConversationId");
    const handleResize = () => {
      const mobile = window.innerWidth < 640;
      const tablet = window.innerWidth >= 640 && window.innerWidth < 1024;
      setIsMobile(mobile);
      setIsTablet(tablet);
    };

    // Set initial state
    handleResize();

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [isChatPicker]);

  // Close right-side panels when sidebar opens on tablets
  useEffect(() => {
    const handleSidebarOpenedForTablet = () => {
      if (isTablet) {
        if (showSelectedPanel) {
          handleClosePanel();
        }
        closeCollectionPanel();
      }
    };

    window.addEventListener(
      "sidebarOpenedForTablet",
      handleSidebarOpenedForTablet,
    );
    return () => {
      window.removeEventListener(
        "sidebarOpenedForTablet",
        handleSidebarOpenedForTablet,
      );
    };
  }, [isTablet, showSelectedPanel, handleClosePanel, closeCollectionPanel]);

  // Use controlled or local state for selected datasets
  const currentSelectedDatasets = onSelectedDatasetsChange
    ? selectedDatasets
    : localSelectedDatasets;
  const setCurrentSelectedDatasets =
    onSelectedDatasetsChange || setLocalSelectedDatasets;

  // Set mounted to true after first render (client-side only)
  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Load viewMode from localStorage only after component mounts
  useEffect(() => {
    if (isMounted) {
      const stored = localStorage.getItem("browseViewMode");
      if (stored && (stored === "grid" || stored === "list")) {
        setViewMode(stored);
      }
    }
  }, [isMounted]);

  // Save viewMode to localStorage whenever it changes (only when mounted)
  useEffect(() => {
    if (isMounted) {
      localStorage.setItem("browseViewMode", viewMode);
    }
  }, [viewMode, isMounted]);

  // Sync local filters with propFilters when they change
  useEffect(() => {
    if (propFilters) {
      setFilters(propFilters);
    }
  }, [propFilters]);

  // Animate SelectedDatasetsPanel on open
  useEffect(() => {
    if (showSelectedPanel) {
      setIsPanelAnimating(true);
      const t = setTimeout(() => setIsPanelAnimating(false), 50);
      return () => clearTimeout(t);
    }
  }, [showSelectedPanel]);

  // Close actions dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      // Check if the click target is within the dropdown containers
      const target = event.target as Element;

      if (showActionsDropdown) {
        const actionsDropdownContainer = document.querySelector(
          "[data-actions-dropdown]",
        );
        if (
          actionsDropdownContainer &&
          !actionsDropdownContainer.contains(target)
        ) {
          setShowActionsDropdown(false);
        }
      }
    };

    document.addEventListener("click", handleClickOutside);
    return () => {
      document.removeEventListener("click", handleClickOutside);
    };
  }, [showActionsDropdown]);

  const handleOpenPanel = () => {
    closeCollectionPanel();
    if (!showSelectedPanel) {
      setIsPanelAnimating(true);
      if (onReopenSidebar) {
        onReopenSidebar();
      }
      setTimeout(() => setIsPanelAnimating(false), 50);
    }
    // On tablets, request sidebar to close to ensure only one panel is visible
    if (isTablet) {
      window.dispatchEvent(new CustomEvent("requestCloseSidebarForTablet"));
    }
  };

  const openCollectionPanel = () => {
    if (showSelectedPanel) handleClosePanel();
    if (!isCollectionPanelOpen) {
      setCollectionPanel("entering");
      setTimeout(
        () => setCollectionPanel((s) => (s === "entering" ? "open" : s)),
        50,
      );
    }
    if (isTablet) {
      window.dispatchEvent(new CustomEvent("requestCloseSidebarForTablet"));
    }
  };

  function closeCollectionPanel() {
    if (!isCollectionPanelOpen) return;
    setCollectionPanel("closing");
    setTimeout(
      () => setCollectionPanel((s) => (s === "closing" ? "closed" : s)),
      500,
    );
  }

  function handleClosePanel() {
    setIsPanelClosing(true);
    setTimeout(() => {
      if (onCloseSidebar) {
        onCloseSidebar();
      }
      setIsPanelClosing(false);
    }, 500);
  }

  // All other filtering is done on the backend. The frontend Access filter is
  // not applied: see ACCESS_FILTER_UNAVAILABLE_MESSAGE.
  const filteredDatasets = datasets;
  const hasStaleAccessFilter = Boolean(filters.access);
  const displayedFilters = useMemo(
    () => (filters.access ? { ...filters, access: "" } : filters),
    [filters],
  );

  const [selectAllNotice, setSelectAllNotice] = useState<{
    text: string;
    selection: string;
  }>();
  const selectAll = () => {
    const allIds = filteredDatasets.filter(canSelect).map((d) => d.id);
    const text = dropNotice(
      "selectAll",
      filteredDatasets.length - allIds.length,
    );
    setSelectAllNotice(text ? { text, selection: allIds.join() } : undefined);
    setCurrentSelectedDatasets(allIds);
  };
  const shownSelectAllNotice =
    selectAllNotice?.selection === currentSelectedDatasets.join()
      ? selectAllNotice.text
      : undefined;

  const handleDatasetClick = (dataset: DatasetWithCollections) => {
    if (!isModal) {
      router.push(getNavigationUrl(`/datasets/${dataset.id}`));
    }
  };

  const handleDatasetSelect = (datasetId: string, isSelected: boolean) => {
    if (isSelected) {
      setCurrentSelectedDatasets([...currentSelectedDatasets, datasetId]);
      // Open the SelectedDatasetsPanel when a dataset is selected
      if (!isChatPicker) handleOpenPanel();
    } else {
      setCurrentSelectedDatasets(
        currentSelectedDatasets.filter((id) => id !== datasetId),
      );
    }
  };

  const handleApplyFilters = (newFilters: FilterState) => {
    if (onApplyFilters) {
      onApplyFilters(newFilters);
    }
    setFilters(newFilters);
    setShowFilterModal(false);
  };

  const handleAddToCollection = (dataset: DatasetWithCollections) => {
    if (isModal) {
      setModalDatasetIds([dataset.id]);
      setShowCreateCollectionModal(true);
      return;
    }
    if (collectionDatasets.includes(dataset.id)) {
      setCollectionList(
        collectionItems.filter((item) => item.id !== dataset.id),
      );
      return;
    }
    setCollectionList([...collectionItems, dataset]);
    openCollectionPanel();
  };

  const handleAddListToCollection = () => {
    setModalDatasetIds(collectionDatasets);
    setShowCreateCollectionModal(true);
  };

  const removeFilter = (filterKey: keyof FilterState) => {
    const newFilters = { ...filters };

    // Reset the specific filter
    if (filterKey === "access") {
      newFilters.access = "";
    } else if (filterKey === "creationYear") {
      newFilters.creationYear = { start: "", end: "" };
    } else if (filterKey === "datasetSize") {
      newFilters.datasetSize = { start: "", end: "" };
    } else if (filterKey === "fieldsOfScience") {
      newFilters.fieldsOfScience = [];
    } else if (filterKey === "license") {
      newFilters.license = [];
    }

    // Update local state
    setFilters(newFilters);

    // Trigger backend refetch by calling onApplyFilters
    if (onApplyFilters) {
      onApplyFilters(newFilters);
    }
  };

  const clearSearch = () => {
    onSearchTermChange?.("");
    onSearchTermSubmit?.("");
  };

  const isFiltered = !isSmartSearchEnabled && hasFilters(filters);
  const isPicker = isChatPicker || (isModal && !selectsForChat);
  const isPanelVisible = showSelectedPanel || isPanelClosing;
  const datasetSearchExamples = useDatasetSearchExamples();
  const shouldShowSmartExamples =
    showSearchAndFilters !== false &&
    isSmartSearchEnabled &&
    (searchTerm ?? "").trim().length === 0;

  const filteredPackages = useMemo(() => {
    const term = (searchTerm ?? "").trim();
    if (!datasetPackagingEnabled || term.length === 0) return [];
    const nameById = new Map(mockDatasets.map(({ id, title }) => [id, title]));
    return filterPackagesBySearchTerm(
      mockPackages,
      term,
      (id): string => nameById.get(id) ?? id,
    );
  }, [datasetPackagingEnabled, searchTerm]);

  const shouldShowPackageCarousel =
    datasetPackagingEnabled &&
    !isChatPicker &&
    showSearchAndFilters !== false &&
    (searchTerm ?? "").trim().length > 0;

  return (
    <div
      className={`flex relative ${isPicker ? "min-h-full" : "min-h-screen"}`}
    >
      <div
        className={`flex-1 min-w-0 transition-all duration-500 ease-out ${
          isPanelVisible || collectionPanel !== "closed" ? "sm:pr-[388px]" : ""
        }`}
      >
        <div
          className={`max-w-5xl mx-auto relative transition-all duration-500 ease-out ${isPicker ? "py-4" : "py-4 sm:py-10"}`}
        >
          {collectionHeader && (
            <div className="px-4 sm:px-6 mb-4">{collectionHeader.heading}</div>
          )}
          {!isPicker && (
            <div
              className={`flex flex-wrap items-start sm:items-center justify-between mb-4 px-4 sm:px-6 ${collectionHeader ? "gap-2" : "gap-3"}`}
            >
              <div className={collectionHeader ? "flex-auto" : "flex-1"}>
                {collectionHeader ? (
                  <div className="flex gap-2 flex-wrap items-center">
                    {collectionHeader.actions}
                    {!isPanelVisible && collectionHeader.chatAction}
                  </div>
                ) : (
                  (title || subtitle) && (
                    <>
                      <h1 className="text-H2-32-semibold sm:text-H2-24-semibold text-gray-750">
                        {title}
                      </h1>
                      <p className="text-H2-20-regular text-gray-650">
                        {subtitle}
                      </p>
                    </>
                  )
                )}
              </div>
              {/* Right side buttons - hide when editing */}
              {(!collectionHeader ||
                (!collectionHeader.editing &&
                  currentSelectedDatasets.length > 0)) && (
                <div
                  className={`flex flex-wrap items-center ${collectionHeader ? "ml-auto gap-2 max-sm:w-full" : "gap-3"}`}
                >
                  {/* Selected datasets counter - clickable when sidebar is closed */}
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (showSelectedPanel) handleClosePanel();
                      else handleOpenPanel();
                    }}
                    className={`flex items-center gap-2 transition-all duration-200 ${collectionHeader ? "max-sm:flex-1" : ""}`}
                  >
                    <Database className="w-4 h-4 text-icon" />
                    {currentSelectedDatasets.length} Selected
                  </Button>
                  {collectionDatasets.length > 0 && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        if (isCollectionPanelOpen) closeCollectionPanel();
                        else openCollectionPanel();
                      }}
                      className="flex items-center gap-2 transition-all duration-200"
                    >
                      <PackagePlus className="w-4 h-4 text-icon" />
                      {collectionDatasets.length} to add
                    </Button>
                  )}
                  {/* Actions dropdown button */}
                  {currentSelectedDatasets.length > 0 && (
                    <div className="relative" data-actions-dropdown>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label="Selected dataset actions"
                        aria-expanded={showActionsDropdown}
                        aria-controls={
                          showActionsDropdown ? actionsPanelId : undefined
                        }
                        onClick={() =>
                          setShowActionsDropdown(!showActionsDropdown)
                        }
                        className="p-2 min-w-0 w-10 h-10 rounded-full border border-gray-300 hover:bg-gray-50"
                      >
                        <MoreHorizontal className="w-4 h-4 text-icon" />
                      </Button>

                      {/* Actions dropdown menu */}
                      {showActionsDropdown && (
                        <div
                          id={actionsPanelId}
                          data-actions-dropdown
                          className="absolute right-0 top-full mt-1 z-50 bg-white rounded-lg shadow-lg border border-gray-200 py-1 min-w-60"
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setShowActionsDropdown(false);
                              selectAll();
                              handleOpenPanel();
                            }}
                            className="flex items-center gap-3 w-full px-4 py-2 text-left text-gray-700 hover:bg-gray-50 transition-colors"
                          >
                            <ArrowRightLeft className="w-4 h-4 text-icon" />
                            Select All
                          </button>
                          {onEditDataset &&
                            currentSelectedDatasets.length === 1 && (
                              <button
                                type="button"
                                className="flex items-center gap-3 w-full px-4 py-2 text-left text-gray-700 hover:bg-gray-50"
                                onClick={() => {
                                  setShowActionsDropdown(false);
                                  onEditDataset(currentSelectedDatasets[0]);
                                }}
                              >
                                <Pencil className="size-4 text-icon" /> Edit
                                dataset
                              </button>
                            )}
                          {onBulkRemoveDatasets && (
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setShowActionsDropdown(false);
                                if (currentSelectedDatasets.length === 0)
                                  return;
                                await onBulkRemoveDatasets([
                                  ...currentSelectedDatasets,
                                ]);
                              }}
                              className="flex items-center gap-3 w-full px-4 py-2 text-left text-gray-700 hover:bg-gray-50 transition-colors"
                            >
                              <Trash2 className="w-4 h-4 text-icon" />
                              Remove from collection
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {/* Smart Search banner */}
          {showSearchAndFilters !== false && (
            <div className="px-4 sm:px-6">
              <SmartSearch
                enabled={isSmartSearchEnabled}
                onToggle={(val) => {
                  if (onSmartSearchToggle) {
                    onSmartSearchToggle(!!val);
                  } else {
                    setIsSmartSearchEnabledLocal(!!val);
                  }
                }}
              />
            </div>
          )}

          {/* Search and filters */}
          {showSearchAndFilters !== false && (
            <div className="flex flex-col sm:flex-row items-end sm:items-center gap-4 mb-4 px-4 sm:px-6">
              <div className="flex-1 w-full">
                <Search
                  smart={isSmartSearchEnabled}
                  placeholder={
                    isSmartSearchEnabled
                      ? "Describe what you need, e.g. “rainfall data in Central Europe”…"
                      : "Search by name or keyword…"
                  }
                  value={searchTerm}
                  onChange={(value) => {
                    onSearchTermChange?.(value);
                    // Emptying the box ends the search, like the clear button
                    // (the box does not submit under 3 characters).
                    if (value.trim() === "") onSearchTermSubmit?.("");
                  }}
                  onSearch={(value) => onSearchTermSubmit?.(value)}
                  onClear={clearSearch}
                />
              </div>
              {/* Smart search results are ranked by relevance: no filters. */}
              {!isSmartSearchEnabled && (
                <Button
                  variant="outline"
                  className="flex items-center gap-1.5"
                  onClick={() => {
                    retryFailedVocabularies();
                    setShowFilterModal(true);
                  }}
                >
                  <Filter className="w-4 h-4 text-icon" />
                  Filter
                </Button>
              )}
              {!isMobile && (
                <Switch
                  leftIcon={ListChecks}
                  rightIcon={Grid2X2}
                  value={viewMode === "grid" ? "right" : "left"}
                  onChange={(value) =>
                    setViewMode(value === "right" ? "grid" : "list")
                  }
                />
              )}
            </div>
          )}
          {shouldShowPackageCarousel && (
            <div
              className="overflow-hidden px-4 sm:px-6 mb-4 animate-in"
              role="region"
              aria-label="Example package suggestions"
            >
              <button
                type="button"
                onClick={() =>
                  setIsPackageCarouselCollapsed(!isPackageCarouselCollapsed)
                }
                className="flex w-full items-center justify-between text-left mb-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 rounded"
                aria-expanded={!isPackageCarouselCollapsed}
              >
                <h3 className="text-body-16-semibold text-gray-750">
                  Example packages
                </h3>
                {isPackageCarouselCollapsed ? (
                  <ChevronDown
                    className="w-5 h-5 text-icon shrink-0"
                    aria-hidden
                  />
                ) : (
                  <ChevronUp
                    className="w-5 h-5 text-icon shrink-0"
                    aria-hidden
                  />
                )}
              </button>
              {!isPackageCarouselCollapsed && (
                <PackageCarousel
                  packages={filteredPackages}
                  datasets={mockDatasets}
                  selectedPackageIds={selectedPackageIds}
                  onSelectPackage={onPackageSelect ?? (() => {})}
                  onDeselectPackage={onPackageDeselect ?? (() => {})}
                />
              )}
            </div>
          )}
          {/* Smart search examples: the list stays, examples sit above it */}
          {shouldShowSmartExamples && datasetSearchExamples.length > 0 && (
            <div className="px-4 sm:px-6 mb-4">
              <p className="text-body-14-regular text-gray-650 mb-2">
                Try an example:
              </p>
              <SmartSearchExamples
                showHeader={false}
                align="start"
                examples={datasetSearchExamples}
                onPickExample={(value) => {
                  if (onSearchTermChange) onSearchTermChange(value);
                  if (onSearchTermSubmit) onSearchTermSubmit(value);
                }}
              />
            </div>
          )}
          {/* Active Filters */}
          {!isSmartSearchEnabled && (
            <ActiveFilters
              filters={displayedFilters}
              fieldsOfScienceCategories={fieldsOfScienceCategories}
              licenses={licenses}
              onRemoveFilter={removeFilter}
              showSearchAndFilters={showSearchAndFilters}
            />
          )}
          {showSearchAndFilters !== false && hasStaleAccessFilter && (
            <p
              role="status"
              className="mb-4 px-4 text-body-14-regular text-gray-650 sm:px-6"
            >
              {ACCESS_FILTER_UNAVAILABLE_MESSAGE}
            </p>
          )}
          {shownSelectAllNotice && !isPanelVisible && (
            <div className="mb-4 px-4 sm:px-6">
              <InlineNotice tone="caution" title={shownSelectAllNotice} />
            </div>
          )}
          {/* Results count and sorting */}
          {showSearchAndFilters !== false && (
            <div className="flex items-center justify-between mb-4 px-4 sm:px-6">
              <p
                aria-live="polite"
                className="text-body-14-regular text-gray-650"
              >
                {isLoading ? (
                  appliedSearchTerm ? (
                    "Searching…"
                  ) : (
                    "Loading datasets…"
                  )
                ) : isChatPicker && error ? null : (
                  <>
                    Showing:{" "}
                    <span className="text-body-14-medium text-gray-750">
                      {filteredDatasets.length}
                      {totalCount && totalCount > filteredDatasets.length
                        ? ` of ${totalCount}`
                        : ""}{" "}
                      {(totalCount ?? filteredDatasets.length) === 1
                        ? "result"
                        : "results"}
                    </span>
                  </>
                )}
              </p>
              {isSmartSearchEnabled ? (
                <span className="text-body-14-regular text-gray-650">
                  {shouldShowSmartExamples
                    ? "Describe what you need to rank by relevance"
                    : "Sorted by relevance"}
                </span>
              ) : (
                <SortingDropdown
                  value={sortBy}
                  onChange={(value) => onSortByChange?.(value)}
                  options={SORTING_OPTIONS}
                  triggerLabel="Sorting"
                />
              )}
            </div>
          )}
          {/* Main content area - do not shift cards when modal is open */}
          <div className="transition-all duration-300 px-4 sm:px-6">
            {/* Loader or error */}
            {isLoading ? (
              <>
                {isSmartSearchEnabled && appliedSearchTerm && (
                  <div className="flex flex-col items-center gap-1 pt-4 pb-8 text-center">
                    <WorkingStatus
                      messages={SMART_SEARCH_STATUS}
                      repeat={false}
                      announcement={`Searching for “${appliedSearchTerm}”`}
                      iconSize={20}
                    />
                    <p className="max-w-xl line-clamp-2 break-words text-body-14-regular text-gray-650">
                      for “{appliedSearchTerm}”
                    </p>
                  </div>
                )}
                <div
                  className={
                    viewMode === "grid"
                      ? "grid grid-cols-1 md:grid-cols-2 gap-4"
                      : "grid grid-cols-1 gap-4"
                  }
                >
                  {Array.from({ length: 6 }).map((_, index) => (
                    <DatasetCardSkeleton key={index} viewMode={viewMode} />
                  ))}
                </div>
              </>
            ) : error ? (
              <div className="text-red-600 text-center py-8">
                <ErrorMessage error={error} />
                {onRetry && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mx-auto mt-4 flex"
                    onClick={onRetry}
                  >
                    Try again
                  </Button>
                )}
              </div>
            ) : (
              <div
                className={
                  viewMode === "grid"
                    ? "grid grid-cols-1 md:grid-cols-2 gap-4"
                    : "grid grid-cols-1 gap-4"
                }
              >
                {filteredDatasets.map((dataset, index) => (
                  <DatasetCard
                    key={dataset.id || `dataset-${index}`}
                    dataset={dataset}
                    onClick={() => handleDatasetClick(dataset)}
                    isMultiSelected={
                      currentSelectedDatasets.includes(dataset.id) ||
                      alreadyInChat?.includes(dataset.id)
                    }
                    onSelect={(isSelected) =>
                      handleDatasetSelect(dataset.id, isSelected)
                    }
                    showSelectButton
                    isSelectionLocked={alreadyInChat?.includes(dataset.id)}
                    selectDisabledReason={
                      canSelect(dataset)
                        ? undefined
                        : CHAT_SELECT_DISABLED_REASON
                    }
                    onRemove={
                      onRemoveDataset
                        ? () => onRemoveDataset(dataset.id)
                        : undefined
                    }
                    viewMode={viewMode}
                    onAddToCollection={() => handleAddToCollection(dataset)}
                    isAddedToCollection={collectionDatasets.includes(
                      dataset.id,
                    )}
                    showAddButton={showAddButton && !isPicker}
                    showFavoriteButton={!isChatPicker}
                    hasSidePanelOpen={
                      (showSelectedPanel && !isPanelClosing) ||
                      isCollectionPanelOpen
                    }
                    isSmartSearchEnabled={isSmartSearchEnabled}
                  />
                ))}
              </div>
            )}
            {!isLoading && !error && hasMore && onLoadMore && (
              <div className="flex flex-col items-center gap-2 py-6">
                {loadMoreError && (
                  <p role="alert" className="text-body-14-regular text-red-600">
                    <ErrorMessage error={loadMoreError} />
                  </p>
                )}
                <button
                  type="button"
                  onClick={onLoadMore}
                  disabled={isLoadingMore}
                  className="text-body-14-regular text-slate-500 hover:text-slate-700 hover:underline disabled:no-underline disabled:opacity-60 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-850"
                >
                  {isLoadingMore ? "Loading…" : "Load more datasets"}
                </button>
              </div>
            )}
            {/* Empty state */}
            {!isLoading &&
              !error &&
              filteredDatasets.length === 0 &&
              (collectionHeader ? (
                <p className="py-10 text-gray-650 text-center" role="status">
                  {collectionHeader.hasUnavailable
                    ? "No visible datasets in this collection."
                    : "This collection is empty."}
                </p>
              ) : (
                <div className="text-center py-18 space-y-2">
                  <SearchIcon className="w-10 h-10 mx-auto text-slate-350" />
                  {isChatPicker ? (
                    <>
                      <h3 className="text-body-16-semibold text-slate-850">
                        {appliedSearchTerm
                          ? `No datasets you can chat with match “${appliedSearchTerm}”${isFiltered ? " and the filters" : ""}.`
                          : isFiltered
                            ? "No datasets you can chat with match the filters."
                            : "No datasets you can chat with were found."}
                      </h3>
                      {appliedSearchTerm && (
                        <Button
                          variant="tertiary"
                          size="sm"
                          className="mx-auto"
                          onClick={clearSearch}
                        >
                          Clear search
                        </Button>
                      )}
                      {isFiltered && (
                        <Button
                          variant="tertiary"
                          size="sm"
                          className="mx-auto"
                          onClick={() =>
                            handleApplyFilters(getDefaultFilters())
                          }
                        >
                          Clear filters
                        </Button>
                      )}
                    </>
                  ) : appliedSearchTerm && isSmartSearchEnabled ? (
                    <>
                      <h3 className="text-body-16-semibold text-slate-850">
                        No datasets found for “{appliedSearchTerm}”.
                      </h3>
                      <p className="text-body-14-regular text-gray-650">
                        Try describing what you need in other words.
                      </p>
                    </>
                  ) : appliedSearchTerm ? (
                    <>
                      <h3 className="text-body-16-semibold text-slate-850">
                        No dataset names or descriptions contain “
                        {appliedSearchTerm}”.
                      </h3>
                      <p className="text-body-14-regular text-gray-650">
                        Try fewer or different words
                        {onSmartSearchToggle
                          ? ", or let Smart search look inside the data."
                          : "."}
                      </p>
                      {onSmartSearchToggle && (
                        <Button
                          variant="tertiary"
                          size="sm"
                          className="mx-auto"
                          onClick={() => onSmartSearchToggle(true)}
                        >
                          Turn on Smart search
                        </Button>
                      )}
                    </>
                  ) : (
                    <>
                      <h3 className="text-body-16-semibold text-slate-850">
                        No datasets found matching your search criteria.
                      </h3>
                      <p className="text-body-14-regular text-gray-650">
                        Try rephrasing your question or using different
                        keywords.
                      </p>
                    </>
                  )}
                </div>
              ))}
          </div>
        </div>
      </div>

      {/* Filter Modal */}
      <FilterModal
        isVisible={showFilterModal}
        onClose={() => setShowFilterModal(false)}
        onApplyFilters={handleApplyFilters}
        currentFilters={filters}
        fieldsOfScienceCategories={fieldsOfScienceCategories}
        licenses={licenses}
        isLoadingFieldsOfScience={isLoadingFieldsOfScience}
        isLoadingLicenses={isLoadingLicenses}
        accessUnavailableReason={ACCESS_FILTER_UNAVAILABLE_MESSAGE}
      />

      {/* Create Collection Modal */}
      <CreateCollectionModal
        isVisible={showCreateCollectionModal}
        onClose={() => {
          setShowCreateCollectionModal(false);
          setModalDatasetIds([]);
        }}
        onDatasetsAdded={() => {
          setCollectionList([]);
          closeCollectionPanel();
        }}
        selectedDatasets={modalDatasetIds}
        datasets={collectionItems.length ? collectionItems : datasets}
      />

      {/* Selected Datasets Panel (right side, under header similar to Chat) */}
      {(showSelectedPanel || isPanelClosing) && (
        <div className="fixed right-0 bottom-0 top-18 z-40 w-full sm:w-[380px] will-change-transform pointer-events-none">
          <div
            className={`h-full transition-transform duration-500 ease-out pointer-events-auto ${
              isPanelAnimating
                ? "translate-x-full"
                : isPanelClosing
                  ? "translate-x-full"
                  : "translate-x-0"
            }`}
          >
            <SelectedDatasetsPanel
              selectedDatasetIds={currentSelectedDatasets}
              datasets={datasets}
              selectedPackageIds={
                datasetPackagingEnabled ? selectedPackageIds : []
              }
              packages={mockPackages}
              packageDatasets={mockDatasets}
              onRemoveDataset={(id: string) => handleDatasetSelect(id, false)}
              onChatWithData={onChatWithData}
              chatLabel={
                collectionHeader
                  ? `Chat with selected (${currentSelectedDatasets.length})`
                  : undefined
              }
              onClose={handleClosePanel}
              onDeselectAll={
                onDeselectAll ?? (() => setCurrentSelectedDatasets([]))
              }
              notice={
                shownSelectAllNotice && (
                  <InlineNotice tone="caution" title={shownSelectAllNotice} />
                )
              }
            />
          </div>
        </div>
      )}

      {collectionPanel !== "closed" && (
        <div className="fixed right-0 bottom-0 top-18 z-40 w-full sm:w-[380px] will-change-transform pointer-events-none">
          <div
            className={`h-full transition-transform duration-500 ease-out pointer-events-auto ${
              collectionPanel === "open" ? "translate-x-0" : "translate-x-full"
            }`}
          >
            <SelectedDatasetsPanel
              selectedDatasetIds={collectionDatasets}
              datasets={collectionPanelDatasets}
              onRemoveDataset={(id: string) =>
                setCollectionList(
                  collectionItems.filter((item) => item.id !== id),
                )
              }
              onAddToCollection={handleAddListToCollection}
              onClose={closeCollectionPanel}
              onDeselectAll={() => setCollectionList([])}
            />
          </div>
        </div>
      )}
    </div>
  );
}
