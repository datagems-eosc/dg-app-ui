"use client";
import { Button } from "@ui/Button";
import { ConfirmationModal } from "@ui/ConfirmationModal";
import { ErrorMessage } from "@ui/ErrorMessage";
import { Input } from "@ui/Input";
import { ChevronLeft, MessageSquare, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import AddDatasetsModal from "@/components/AddDatasetsModal";
import Browse from "@/components/Browse";
import DashboardLayout from "@/components/DashboardLayout";
import { APP_ROUTES } from "@/config/appUrls";
import { useCollections } from "@/contexts/CollectionsContext";
import { useError } from "@/contexts/ErrorContext";
import type { Dataset } from "@/data/dataset";
import { useApi } from "@/hooks/useApi";
import { useChatWithDatasets } from "@/hooks/useChatWithDatasets";
import { useDatasetSearch } from "@/hooks/useDatasetSearch";
import {
  allowsCollection,
  collectionNameError,
  missingIds,
  saveAdditions,
  saveMessage,
} from "@/lib/collections";

import { GatewayError } from "@/lib/gatewayError";
import { getNavigationUrl } from "@/lib/utils";

function accessFailure(error: unknown) {
  const status = error instanceof GatewayError ? error.details.status : null;
  return status === 403 || status === 404 ? status : null;
}

export default function CustomCollectionPage() {
  const { sessionPrincipalId, authAvailability } = useApi();
  const id = useParams()?.id;
  const collectionId = typeof id === "string" ? id : null;

  return sessionPrincipalId && collectionId ? (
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
  );
}

function CustomCollection({ collectionId }: { collectionId: string }) {
  const api = useApi();
  const router = useRouter();
  const { extraCollections, notifyCollectionModified } = useCollections();
  const { showSuccess, showError } = useError();
  const chat = useChatWithDatasets();
  const members = useDatasetSearch({
    scope: { kind: "managed", id: collectionId },
  });
  const collection = members.collection;
  const [selection, setSelection] = useState<string[]>([]);
  const [panel, setPanel] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const [draft, setDraft] = useState<string | null>(null);
  const [savedName, setSavedName] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = useRef(new AbortController());
  const heading = useRef<HTMLHeadingElement>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const canEdit = Boolean(
    collection && allowsCollection(collection, "EditCollection"),
  );
  const editing = draft !== null && canEdit;
  const wasEditing = useRef(false);
  useLayoutEffect(() => {
    if (wasEditing.current && !editing) renameButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  useLayoutEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    return () => controller.abort();
  }, []);
  const back = (
    <Link
      href={APP_ROUTES.COLLECTIONS.ROOT}
      className="inline-flex items-center gap-1 text-sm text-gray-650 hover:underline"
    >
      <ChevronLeft className="size-4" />
      My collections
    </Link>
  );
  if (
    (members.error && (!adding || members.error.collectionMissing)) ||
    !collection
  ) {
    return (
      <DashboardLayout>
        <div className="max-w-5xl mx-auto px-4 py-4 sm:px-6 sm:py-10">
          {back}
          {members.error ? (
            <div className="my-6 space-y-3">
              <div role="alert">
                <ErrorMessage error={members.error} />
              </div>
              {!members.error.collectionMissing && (
                <Button variant="outline" onClick={members.reload}>
                  Retry loading datasets
                </Button>
              )}
            </div>
          ) : (
            <p className="py-6" role="status">
              Loading collection…
            </p>
          )}
        </div>
      </DashboardLayout>
    );
  }

  const disabled = busy || members.isLoading || Boolean(members.error);
  const datasets = members.datasets.filter((d) => !removed.includes(d.id));
  const ids = datasets.map((d) => d.id);
  const selected = selection.filter((id) => ids.includes(id));
  const unavailable = (collection.datasetCount ?? 0) - members.datasets.length;
  const name = savedName ?? collection.name;
  const handleWriteError = (error: unknown, fallback: string) => {
    const status = accessFailure(error);
    if (!status) {
      showError(fallback);
      return;
    }
    setDraft(null);
    setSavedName(undefined);
    notifyCollectionModified();
    members.reload();
    showError(
      status === 403
        ? "You don’t have permission to make this change."
        : "This collection is unavailable.",
    );
  };
  const nameError = collectionNameError(draft ?? "");
  const rename = async () => {
    const next = draft?.trim();
    if (
      !next ||
      nameError ||
      next === name ||
      !collection.code ||
      disabled ||
      !canEdit
    )
      return;
    const { signal } = active.current;
    setBusy(true);
    try {
      await api.renameCollection(collectionId, next, collection.code);
      notifyCollectionModified();
      if (signal.aborted) return;
      setSavedName(next);
      setDraft(null);
      showSuccess(
        saveMessage(
          "renamed",
          { id: collectionId, name: next },
          extraCollections,
        ),
      );
    } catch (error) {
      if (!signal.aborted)
        handleWriteError(error, "Couldn’t rename this collection.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };
  const canDelete = allowsCollection(collection, "DeleteCollection");
  const deleteCollection = async () => {
    if (!canDelete || disabled) return;
    const { signal } = active.current;
    setBusy(true);
    try {
      await api.deleteCollection(collectionId);
      notifyCollectionModified();
      if (signal.aborted) return;
      showSuccess("Collection deleted.");
      router.push(getNavigationUrl(APP_ROUTES.COLLECTIONS.ROOT));
    } catch (error) {
      if (signal.aborted) return;
      setBusy(false);
      setDeleting(false);
      handleWriteError(error, "Couldn’t delete this collection.");
    }
  };
  const add = async (records: Dataset[]) => {
    const { signal } = active.current;
    const missing = missingIds(
      {
        ...collection,
        datasets: collection.datasets?.filter((d) => !removed.includes(d.id)),
      },
      records.map((d) => d.id),
    );
    if (!missing.length) {
      showSuccess("Already in this collection.");
      return [];
    }
    if (!canEdit || disabled) return missing;
    setBusy(true);
    try {
      const [result] = await saveAdditions(
        [{ id: collectionId, name, ids: missing }],
        (id, dataset) => api.addDatasetToUserCollection(id, dataset, signal),
        signal,
        api.queryUserCollections,
      );
      if (!signal.aborted) {
        notifyCollectionModified();
        setRemoved([]);
        members.reload();
        if (result.blocked) {
          showError(result.blocked);
          return [];
        }
        if (!result.ids.length)
          showSuccess(
            missing.length === 1
              ? "Dataset added to collection."
              : `${missing.length} datasets added to collection.`,
          );
      }
      return result.ids;
    } catch {
      if (signal.aborted) notifyCollectionModified();
      return missing;
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };
  const remove = async (targets: string[]) => {
    if (!canEdit || disabled || !targets.length) return;
    const { signal } = active.current;
    setBusy(true);
    heading.current?.focus({ preventScroll: true });
    setRemoved((previous) => [...previous, ...targets]);
    const results = await Promise.allSettled(
      targets.map((id) =>
        api.removeDatasetFromUserCollection(collectionId, id),
      ),
    );
    const failed = targets.filter((_, i) => results[i].status === "rejected");
    const saved = targets.filter((id) => !failed.includes(id));
    const recheck = results.some(
      (result) => result.status === "rejected" && accessFailure(result.reason),
    );
    if (saved.length || recheck) notifyCollectionModified();
    if (signal.aborted) return;
    if (recheck) members.reload();
    setRemoved((previous) => previous.filter((id) => !failed.includes(id)));
    setSelection((previous) => previous.filter((id) => !saved.includes(id)));
    if (failed.length)
      showError(
        saved.length
          ? `${saved.length} removed. Couldn’t remove ${failed.length}.`
          : "Couldn’t remove from collection.",
      );
    else
      showSuccess(
        saved.length === 1
          ? "Dataset removed from collection."
          : `${saved.length} datasets removed from collection.`,
      );
    setBusy(false);
  };
  return (
    <DashboardLayout>
      {adding && canEdit && (
        <CollectionDatasetPicker
          onClose={() => setAdding(false)}
          onAdd={add}
          retryLoad={members.error ? members.reload : undefined}
          pending={members.isLoading}
        />
      )}
      <ConfirmationModal
        isVisible={deleting && canDelete}
        onClose={() => setDeleting(false)}
        onConfirm={deleteCollection}
        title="Delete collection?"
        message1={`Delete “${name}”?`}
        message2="The datasets will still be available outside this collection."
        confirmText="Delete"
        confirmVariant="danger"
        isLoading={busy}
        actionLayout="responsive"
      />
      <Browse
        collectionHeader={{
          hasUnavailable: unavailable > 0,
          editing,
          heading: (
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2">
              <div className="flex items-center max-sm:min-h-9 sm:col-span-2">
                {back}
              </div>
              {editing ? (
                <div className="col-span-2 flex flex-col gap-2 max-w-xl">
                  <h1 className="text-H2-32-semibold text-slate-850">
                    Rename collection
                  </h1>
                  <Input
                    name="collection-name"
                    className="h-10 text-base"
                    aria-label="Collection name"
                    autoFocus
                    value={draft}
                    error={nameError}
                    aria-invalid={Boolean(nameError)}
                    disabled={disabled}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setDraft(null);
                      if (event.key === "Enter") void rename();
                    }}
                  />
                </div>
              ) : (
                <>
                  <div className="col-span-2 sm:col-span-1 flex min-w-0 items-start gap-2">
                    <h1
                      ref={heading}
                      tabIndex={-1}
                      className="text-H2-32-semibold text-slate-850 wrap-anywhere focus:outline-none"
                    >
                      {name}
                    </h1>
                    {canEdit && collection.code && (
                      <Button
                        ref={renameButton}
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Rename collection"
                        className="shrink-0 sm:mt-1.5 shadow-none [&>svg]:stroke-icon"
                        disabled={disabled}
                        onClick={() => setDraft(name)}
                      >
                        <Pencil className="size-5" />
                      </Button>
                    )}
                  </div>
                  {canDelete && (
                    <Button
                      variant="outline"
                      className="col-start-2 row-start-1 sm:row-start-2 self-start sm:mt-0.5 max-sm:size-9 max-sm:p-0 max-sm:border-transparent max-sm:shadow-none"
                      title="Delete collection"
                      disabled={disabled}
                      onClick={() => setDeleting(true)}
                    >
                      <Trash2 className="size-4 sm:mr-2" />
                      <span className="max-sm:sr-only">Delete collection</span>
                    </Button>
                  )}
                  <p className="col-span-2 text-gray-650">
                    {ids.length} {ids.length === 1 ? "dataset" : "datasets"}
                    {unavailable > 0 && ` · ${unavailable} unavailable`}
                  </p>
                </>
              )}
            </div>
          ),
          actions: editing ? (
            <div className="grid w-full max-w-xl grid-cols-2 gap-2 sm:flex">
              <Button
                variant="outline"
                disabled={disabled}
                onClick={() => setDraft(null)}
              >
                Cancel
              </Button>
              <Button
                disabled={
                  disabled ||
                  Boolean(nameError) ||
                  !draft?.trim() ||
                  draft.trim() === name
                }
                onClick={rename}
              >
                Save
              </Button>
            </div>
          ) : (
            canEdit && (
              <Button
                variant="outline"
                className="max-sm:w-full"
                disabled={disabled}
                onClick={() => setAdding(true)}
              >
                <Plus className="size-4 mr-2" />
                Add datasets
              </Button>
            )
          ),
          chatAction: !editing && (
            <Button
              variant={ids.length ? "primary" : "outline"}
              className="max-sm:w-full"
              onClick={() => chat(ids)}
              disabled={!ids.length || disabled}
            >
              <MessageSquare className="size-4 mr-2" />
              Chat with this collection
            </Button>
          ),
        }}
        title=""
        subtitle=""
        datasets={datasets}
        showSearchAndFilters={false}
        collectionListShownOnly
        showAddButton={false}
        selectedDatasets={selected}
        onSelectedDatasetsChange={setSelection}
        showSelectedPanel={panel && selection.length > 0}
        onCloseSidebar={() => setPanel(false)}
        onReopenSidebar={() => setPanel(true)}
        onEditDataset={(id) =>
          router.push(getNavigationUrl(APP_ROUTES.DATASET_DETAILS(id)))
        }
        onChatWithData={() => chat(selected)}
        onRemoveDataset={canEdit ? (id) => void remove([id]) : undefined}
        onBulkRemoveDatasets={canEdit && !disabled ? remove : undefined}
      />
    </DashboardLayout>
  );
}
function CollectionDatasetPicker({
  onClose,
  onAdd,
  pending,
  retryLoad,
}: {
  onClose: () => void;
  onAdd: (records: Dataset[]) => Promise<string[]>;
  pending: boolean;
  retryLoad?: () => void;
}) {
  const search = useDatasetSearch({ scope: { kind: "all" } });
  return (
    <AddDatasetsModal
      isVisible
      onClose={onClose}
      search={search}
      onRecordsSelected={onAdd}
      selectsForChat={false}
      retryLoad={retryLoad}
      pending={pending}
    />
  );
}
