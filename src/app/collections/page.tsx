"use client";
import { Button } from "@ui/Button";
import { ErrorMessage } from "@ui/ErrorMessage";
import { FoldedChipList } from "@ui/FoldedChipList";
import { Input } from "@ui/Input";
import { NoData } from "@ui/NoData";
import { Folder, MessageSquare, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import CreateCollectionModal from "@/components/CreateCollectionModal";
import DashboardLayout from "@/components/DashboardLayout";
import { APP_ROUTES } from "@/config/appUrls";
import { useCollections } from "@/contexts/CollectionsContext";
import { useApi } from "@/hooks/useApi";
import { useChatWithDatasets } from "@/hooks/useChatWithDatasets";

export default function MyCollections() {
  const { sessionPrincipalId } = useApi();
  return <CollectionList key={sessionPrincipalId} />;
}

function CollectionList() {
  const {
    extraCollections: managed,
    managedError,
    isLoadingExtraCollections,
    refreshExtraCollections,
  } = useCollections();
  const chat = useChatWithDatasets();
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const term = search.trim().toLowerCase();
  const matches = (name?: string) =>
    name?.toLowerCase().includes(term) ?? false;
  const items = managed.filter(
    (c) => matches(c.name) || c.datasets?.some((d) => matches(d.name)),
  );
  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
        <div className="flex flex-wrap gap-4 items-center justify-between mb-6">
          <h1 className="text-H2-32-semibold text-slate-850">My collections</h1>
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4 mr-2" />
            New collection
          </Button>
        </div>
        {managedError ? (
          <div className="flex flex-col items-center gap-3 py-12">
            <div role="alert" className="text-sm text-red-700">
              <ErrorMessage
                error={{
                  ...managedError,
                  text: "Couldn’t load your collections.",
                }}
              />
            </div>
            <Button
              variant="outline"
              onClick={() => void refreshExtraCollections()}
            >
              Try again
            </Button>
          </div>
        ) : isLoadingExtraCollections ? (
          <p role="status">Loading collections…</p>
        ) : !managed.length ? (
          <div role="status">
            <NoData
              icon={Folder}
              title="No collections yet"
              description={
                <>
                  Create a collection or{" "}
                  <Link className="underline" href={APP_ROUTES.BROWSE}>
                    browse Datasets
                  </Link>{" "}
                  to get started.
                </>
              }
            />
          </div>
        ) : (
          <>
            <Input
              type="search"
              name="collection-search"
              icon={<Search className="size-5 text-icon" />}
              aria-label="Search collections and datasets"
              placeholder="Search collections and datasets"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {!items.length && (
              <div role="status" className="mt-5">
                <NoData icon={Search} title="No matching collections" />
              </div>
            )}
            <div className="grid gap-3 mt-5">
              {items.map((collection) => {
                const members = collection.datasets ?? [];
                const named = members.flatMap(({ id, name }) =>
                  name ? [{ id, label: name }] : [],
                );
                const preview = term
                  ? named.sort(
                      (a, b) =>
                        Number(matches(b.label)) - Number(matches(a.label)),
                    )
                  : named;
                return (
                  <article
                    key={collection.id}
                    className="flex flex-col gap-4 min-w-0 bg-white rounded-2xl border border-slate-200 p-4 sm:px-5 lg:flex-row lg:items-center"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="hidden sm:grid size-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700">
                        <Folder aria-hidden className="size-5" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-H6-18-semibold text-slate-850 wrap-anywhere">
                          {collection.name}
                        </h2>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-650 sm:flex-nowrap">
                          <span className="shrink-0">
                            {members.length}{" "}
                            {members.length === 1 ? "dataset" : "datasets"}
                          </span>
                          {preview.length > 0 && (
                            <FoldedChipList
                              keyedItems={preview}
                              label={`Datasets in ${collection.name}`}
                              about={`datasets in ${collection.name}`}
                              visibleItems={2}
                              className="max-w-full sm:border-l sm:border-slate-200 sm:pl-3"
                            />
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        aria-label={`Open ${collection.name}`}
                        href={APP_ROUTES.COLLECTIONS.CUSTOM(collection.id)}
                      >
                        Open
                      </Button>
                      <Button
                        variant="outline"
                        aria-label={`Chat with it: ${collection.name}`}
                        disabled={!members.length}
                        onClick={() => chat(members.map((d) => d.id))}
                      >
                        <MessageSquare className="size-4 mr-2" />
                        Chat with it
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
        {creating && (
          <CreateCollectionModal
            isVisible
            onClose={() => setCreating(false)}
            selectedDatasets={[]}
            datasets={[]}
          />
        )}
      </div>
    </DashboardLayout>
  );
}
