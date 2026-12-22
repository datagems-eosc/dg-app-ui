"use client";

import { Button } from "@ui/Button";
import { Checkbox } from "@ui/Checkbox";
import { Chip } from "@ui/Chip";
import { ErrorMessage } from "@ui/ErrorMessage";
import { Input } from "@ui/Input";
import { CircleAlert, FileText, Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { APP_ROUTES } from "@/config/appUrls";
import { TOAST_MESSAGES } from "@/constants/toastMessages.mjs";
import { useCollections } from "@/contexts/CollectionsContext";
import { useError } from "@/contexts/ErrorContext";
import type { Dataset } from "@/data/dataset";
import { useApi } from "@/hooks/useApi";
import { useCollectionPicker } from "@/hooks/useCollectionPicker";
import { useModalFocus } from "@/hooks/useModalFocus";
import {
  type Addition,
  collectionNameError,
  missingIds,
  pendingAdditions,
  saveAdditions,
  saveMessage,
} from "@/lib/collections";
import { GatewayError, ownCopy } from "@/lib/gatewayError";
import { getNavigationUrl } from "@/lib/utils";

interface CreateCollectionModalProps {
  isVisible: boolean;
  onClose: () => void;
  onDatasetsAdded?: () => void;
  selectedDatasets: string[];
  datasets: Dataset[];
}

type TabType = "create" | "add";

export default function CreateCollectionModal(
  props: CreateCollectionModalProps,
) {
  const [activeTab, setActiveTab] = useState<TabType>("add");
  const api = useApi();
  return props.isVisible ? (
    <CollectionDialog
      key={api.sessionPrincipalId}
      api={api}
      {...props}
      activeTab={props.selectedDatasets.length ? activeTab : "create"}
      setActiveTab={setActiveTab}
    />
  ) : null;
}
function CollectionDialog({
  api,
  activeTab,
  setActiveTab,
  isVisible,
  onClose,
  onDatasetsAdded,
  selectedDatasets,
  datasets,
}: CreateCollectionModalProps & {
  api: ReturnType<typeof useApi>;
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
}) {
  const [collectionName, setCollectionName] = useState("");
  const nameError = collectionNameError(collectionName);
  const canCreate = Boolean(collectionName.trim()) && !nameError;
  const [selectedCollectionIds, setSelectedCollectionIds] = useState<string[]>(
    [],
  );
  const [results, setResults] = useState<Addition[]>([]);
  const attempt = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const { showSuccess, showError } = useError();
  const { extraCollections, notifyCollectionModified } = useCollections();
  const router = useRouter();

  const selectedDatasetObjects = datasets.filter((dataset) =>
    selectedDatasets.includes(dataset.id),
  );

  const picker = useCollectionPicker({
    enabled: isVisible && activeTab === "add",
    scopeKey: JSON.stringify([...selectedDatasets].sort()),
  });
  const customCollections = picker.items;
  const canAdd =
    picker.status === "ready" &&
    selectedCollectionIds.length > 0 &&
    selectedCollectionIds.every((id) =>
      customCollections.some(
        (collection) =>
          collection.id === id &&
          missingIds(collection, selectedDatasets).length,
      ),
    );
  useEffect(() => {
    // Once the rows are visible, this effect could erase a user's first click.
    if (picker.status !== "ready") setSelectedCollectionIds([]);
  }, [picker.owner, picker.status]);
  const handleTabSwitch = (tab: TabType) => setActiveTab(tab);

  const selectionKey = JSON.stringify([
    api.sessionPrincipalId,
    selectedDatasets,
    isVisible,
  ]);
  useEffect(() => {
    setResults([]);
    setBusy(false);
    return () => {
      attempt.current?.abort();
      attempt.current = null;
    };
  }, [selectionKey]);

  const closeDialog = (collectionId?: string) => {
    onClose();
    if (activeTab === "create" && collectionId)
      router.push(
        getNavigationUrl(APP_ROUTES.COLLECTIONS.CUSTOM(collectionId)),
      );
  };

  const save = async () => {
    const create = activeTab === "create";
    if (
      attempt.current ||
      !api.hasToken ||
      (!results.length && (create ? !canCreate : !canAdd))
    )
      return;
    const controller = new AbortController();
    attempt.current = controller;
    setBusy(true);
    try {
      let targets = results.length
        ? await pendingAdditions(
            results,
            api.queryUserCollections,
            controller.signal,
          )
        : results;
      if (!targets.length) {
        if (create) {
          const name = collectionName.trim();
          const response = await api.createUserCollection(name);
          controller.signal.throwIfAborted();
          if (!response?.id) throw new Error("Missing collection ID");
          targets = [
            { id: response.id, name, ids: [...new Set(selectedDatasets)] },
          ];
        } else {
          targets = customCollections
            .filter((c) => selectedCollectionIds.includes(c.id))
            .map((c) => ({
              id: c.id,
              name: c.name,
              ids: missingIds(c, selectedDatasets),
            }));
        }
      }
      const saved = await saveAdditions(
        targets,
        (id, dataset) =>
          api.addDatasetToUserCollection(id, dataset, controller.signal),
        controller.signal,
        api.queryUserCollections,
      );
      notifyCollectionModified();
      if (saved.some((r) => r.ids.length)) {
        setResults(saved);
        return;
      }
      const first = saved[0];
      showSuccess(
        create
          ? saveMessage("created", first, extraCollections)
          : saved.length === 1
            ? TOAST_MESSAGES.datasetAddedToNamedCollection(
                first.name,
                first.added,
              ).message
            : TOAST_MESSAGES.datasetAddedToMultipleCollections(saved.length)
                .message,
      );
      if (selectedDatasets.length) onDatasetsAdded?.();
      setSelectedCollectionIds([]);
      setCollectionName("");
      setResults([]);
      closeDialog(first.id);
    } catch (error) {
      if (controller.signal.aborted) {
        notifyCollectionModified();
        return;
      }
      const status =
        error instanceof GatewayError ? error.details.status : null;
      if (
        create &&
        !results.length &&
        (!status || status === 408 || status >= 500)
      ) {
        notifyCollectionModified();
        onClose();
        showError(
          "Couldn’t confirm creation. Check My collections before trying again.",
        );
      } else {
        showError("Couldn’t save the collection. Try again.");
      }
    } finally {
      if (!controller.signal.aborted) {
        attempt.current = null;
        setBusy(false);
      }
    }
  };

  const handleClose = () => {
    if (attempt.current) return;
    closeDialog(results[0]?.id);
  };

  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus({
    active: isVisible,
    containerRef: dialogRef,
    onEscape: handleClose,
  });

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void save();
    }
  };

  const handleCollectionToggle = (collectionId: string) => {
    setSelectedCollectionIds((prev) =>
      prev.includes(collectionId)
        ? prev.filter((id) => id !== collectionId)
        : [...prev, collectionId],
    );
  };

  const modalContent = (
    <div
      className="fixed inset-0 bg-gray-900/60 z-50 flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        className="bg-white rounded-lg w-full max-w-[550px] shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Collections"
        tabIndex={-1}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-3 sm:px-6 py-4.25 border-b border-slate-200">
          <h2 className="text-H6-18-semibold text-slate-850">
            {selectedDatasets.length ? "Collections" : "New collection"}
          </h2>
          <button
            aria-label="Close collections"
            onClick={handleClose}
            className="p-2 hover:bg-slate-100 rounded-md transition-colors"
          >
            <X strokeWidth={1.25} className="w-5 h-5 text-icon" />
          </button>
        </div>

        {results.length > 0 ? (
          <div
            className="min-h-0 px-3 sm:px-6 overflow-auto wrap-anywhere divide-y divide-slate-200"
            role="alert"
          >
            {results.map((r) => (
              <div
                key={r.id}
                className="flex flex-col gap-1 py-4 text-slate-850"
              >
                <strong>
                  {r.name}
                  {activeTab === "create" ? " created" : ""}
                </strong>
                {r.ids.length > 0 && Boolean(r.added) && (
                  <p className="text-sm text-gray-650">{r.added} added</p>
                )}
                {r.blocked && (
                  <p className="text-sm text-red-700">{r.blocked}</p>
                )}
                <p
                  className={
                    r.ids.length
                      ? "flex items-start gap-1.5 text-sm text-red-700"
                      : "text-sm text-gray-650"
                  }
                >
                  {r.ids.length > 0 && (
                    <CircleAlert
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0"
                    />
                  )}
                  {r.ids.length
                    ? "Couldn’t add: " +
                      r.ids
                        .map(
                          (id) =>
                            selectedDatasetObjects.find((d) => d.id === id)
                              ?.title ?? id,
                        )
                        .join(", ")
                    : "Added"}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <>
            {selectedDatasets.length > 0 && (
              <div className="px-3 sm:px-6 pt-4">
                <div className="flex bg-slate-100 rounded-[40px] p-1">
                  <button
                    disabled={busy}
                    onClick={() => handleTabSwitch("create")}
                    className={`flex-1 py-2.5 px-1 sm:px-4 rounded-full text-sm sm:text-base transition-colors ${
                      activeTab === "create"
                        ? "bg-white text-gray-750"
                        : "text-gray-650 hover:text-gray-950 cursor-pointer"
                    }`}
                  >
                    Create New
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => handleTabSwitch("add")}
                    className={`flex-1 py-2.5 px-1 sm:px-4 rounded-full text-sm sm:text-base transition-colors ${
                      activeTab === "add"
                        ? "bg-white text-gray-750"
                        : "text-gray-650 hover:text-gray-950 cursor-pointer"
                    }`}
                  >
                    Add to existing
                  </button>
                </div>
              </div>
            )}
            {/* Modal Content */}
            <div className="flex-1 min-h-0 px-3 sm:px-6 pt-5 pb-3 overflow-auto">
              {activeTab === "create" ? (
                // Create New Tab
                <>
                  {/* Collection Name Input */}
                  <div className="mb-2">
                    <Input
                      name="collection-name"
                      label="Collection name"
                      placeholder="Enter a collection name"
                      size="large"
                      value={collectionName}
                      error={nameError}
                      aria-invalid={Boolean(nameError)}
                      onChange={(e) => setCollectionName(e.target.value)}
                      onKeyPress={handleKeyPress}
                      disabled={busy}
                      autoFocus
                    />
                  </div>
                </>
              ) : (
                // Add to existing Tab
                <>
                  {/* Collection Selection */}
                  <div className="mb-2">
                    <h3 className="text-body-14-medium text-gray-750 mb-1">
                      Add {selectedDatasets.length}{" "}
                      {selectedDatasets.length === 1 ? "dataset" : "datasets"}{" "}
                      to
                    </h3>

                    {picker.status === "loading" || picker.status === "idle" ? (
                      <div
                        className="text-center py-8 text-gray-500"
                        role="status"
                      >
                        <Loader2
                          className="w-8 h-8 mx-auto mb-2 text-icon animate-spin"
                          aria-hidden="true"
                        />
                        <p className="text-descriptions-12-regular">
                          Loading collections...
                        </p>
                      </div>
                    ) : picker.status === "error" ? (
                      <div className="text-center py-8 text-gray-500">
                        <FileText
                          className="w-8 h-8 mx-auto mb-2 text-icon"
                          aria-hidden="true"
                        />
                        <p
                          role="alert"
                          className="text-descriptions-12-regular"
                        >
                          <ErrorMessage
                            error={ownCopy(
                              picker.failure,
                              "We couldn't load your collections.",
                            )}
                          />
                        </p>
                        <Button
                          variant="outline"
                          className="mt-3"
                          onClick={picker.retry}
                        >
                          Try again
                        </Button>
                      </div>
                    ) : customCollections.length === 0 ? (
                      <div className="text-center py-8 text-gray-500">
                        <FileText className="w-8 h-8 mx-auto mb-2 text-icon" />
                        <p className="text-descriptions-12-regular">
                          No collections available.
                        </p>
                        <p className="text-descriptions-12-regular mt-1">
                          Create a collection first to add datasets.
                        </p>
                      </div>
                    ) : (
                      <div className="p-2 border border-slate-350 rounded-lg overflow-auto max-h-64 sm:max-h-[188px]">
                        <div className="flex flex-col gap-1">
                          {customCollections.map((collection) => {
                            const remaining = missingIds(
                              collection,
                              selectedDatasets,
                            ).length;
                            const added = remaining === 0;
                            const overlap = selectedDatasets.length - remaining;
                            const isSelected =
                              added ||
                              selectedCollectionIds.includes(collection.id);
                            return (
                              <div
                                key={collection.id}
                                onClick={() =>
                                  !busy &&
                                  !added &&
                                  handleCollectionToggle(collection.id)
                                }
                                className={`px-2 py-2 flex items-center justify-between gap-2 rounded-lg transition-colors duration-200 group ${added ? "cursor-default" : "cursor-pointer"} ${
                                  isSelected ? "bg-white" : "hover:bg-slate-100"
                                }`}
                              >
                                <div className="min-w-0">
                                  <Checkbox
                                    id={`collection-${collection.id}`}
                                    checked={isSelected}
                                    disabled={busy || added}
                                    label={collection.name}
                                    onChange={() =>
                                      handleCollectionToggle(collection.id)
                                    }
                                    className="min-w-0 wrap-anywhere focus-within:ring-2"
                                  />
                                  <p className="ml-6 mt-0.5 text-xs text-gray-650">
                                    {collection.datasets?.length ?? 0}{" "}
                                    {collection.datasets?.length === 1
                                      ? "dataset"
                                      : "datasets"}
                                  </p>
                                </div>
                                {overlap > 0 && (
                                  <Chip
                                    color="grey"
                                    size="xs"
                                    className="shrink-0"
                                  >
                                    {added
                                      ? "Added"
                                      : `${overlap} already added`}
                                  </Chip>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </>
        )}
        {/* Modal Footer */}
        <div className="flex items-center justify-end gap-2 px-3 sm:px-6 py-3.75 border-t border-slate-200">
          <Button
            className="max-sm:px-2"
            variant="outline"
            disabled={busy}
            onClick={handleClose}
          >
            {results.length ? "Close" : "Cancel"}
          </Button>
          {(!results.length ||
            results.some((r) => r.ids.length && !r.blocked)) && (
            <Button
              className="max-sm:px-2"
              onClick={save}
              disabled={
                busy ||
                !api.hasToken ||
                (!results.length &&
                  (activeTab === "create" ? !canCreate : !canAdd))
              }
            >
              {busy
                ? "Saving..."
                : results.length
                  ? "Try again"
                  : activeTab === "create"
                    ? "Create Collection"
                    : "Add to Collection"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
  return isVisible ? modalContent : null;
}
