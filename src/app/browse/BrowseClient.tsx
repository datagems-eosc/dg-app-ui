"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import React, { useCallback, useState } from "react";
import Browse from "@/components/Browse";
import DashboardLayout from "@/components/DashboardLayout";
import { useCollections } from "@/contexts/CollectionsContext";
import { useApi } from "@/hooks/useApi";
import { useDatasetSearch } from "@/hooks/useDatasetSearch";
import { chatUrlForDatasets } from "@/lib/chatSelection/handover";
import { getNavigationUrl } from "@/lib/utils";
import type { ApiCollection } from "@/types/collection";
import { useBrowseHandoff } from "./useBrowseHandoff";

export default function BrowseClient() {
  const { sessionPrincipalId, authAvailability } = useApi();
  const searchParams = useSearchParams();
  const selectedCollection = searchParams.get("collection");
  const isCustomCollection = searchParams.get("isCustom") === "true";

  return (
    <DashboardLayout>
      {sessionPrincipalId ? (
        <BrowseDatasets
          key={JSON.stringify([
            sessionPrincipalId,
            selectedCollection,
            isCustomCollection,
          ])}
          selectedCollection={selectedCollection}
          isCustomCollection={isCustomCollection}
          handoffId={searchParams.get("handoff")}
        />
      ) : authAvailability === "loading" ? (
        <p className="p-6" role="status">
          Loading your session…
        </p>
      ) : (
        <p className="p-6" role="alert">
          Sign in again to view datasets.
        </p>
      )}
    </DashboardLayout>
  );
}

function BrowseDatasets({
  selectedCollection,
  isCustomCollection,
  handoffId,
}: {
  selectedCollection: string | null;
  isCustomCollection: boolean;
  handoffId: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const handoff = useBrowseHandoff(handoffId, pathname, router);
  const search = useDatasetSearch({
    scope: selectedCollection
      ? {
          kind: isCustomCollection ? "custom" : "collection",
          id: selectedCollection,
        }
      : { kind: "all" },
    handoff,
  });
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>([]);
  const [selectedPackageIds, setSelectedPackageIds] = useState<string[]>([]);
  const [showSelectedPanel, setShowSelectedPanel] = useState(false);
  const { apiCollections, extraCollections } = useCollections();

  const collectionDisplayName = React.useMemo(() => {
    if (!selectedCollection) return null;
    const list: ApiCollection[] = isCustomCollection
      ? extraCollections
      : apiCollections;
    const found = list.find(
      (c: ApiCollection) => String(c.id) === String(selectedCollection),
    );
    return found && typeof found.name === "string"
      ? String(found.name).replace(/ Collection$/i, "")
      : null;
  }, [
    selectedCollection,
    isCustomCollection,
    apiCollections,
    extraCollections,
  ]);

  const collectionTitle = React.useMemo(() => {
    if (!selectedCollection) return null;
    const base = collectionDisplayName || "Browse";
    return /\bdatasets$/i.test(base) ? base : `${base} Datasets`;
  }, [selectedCollection, collectionDisplayName]);

  const handlePackageSelect = useCallback((packageId: string) => {
    setSelectedPackageIds((prev) =>
      prev.includes(packageId) ? prev : [...prev, packageId],
    );
    setShowSelectedPanel(true);
  }, []);

  const handlePackageDeselect = useCallback((packageId: string) => {
    setSelectedPackageIds((prev) => prev.filter((id) => id !== packageId));
  }, []);

  const handleDeselectAll = useCallback(() => {
    setSelectedDatasets([]);
    setSelectedPackageIds([]);
  }, []);

  const handleCloseSidebar = useCallback(() => {
    setShowSelectedPanel(false);
  }, []);

  const handleReopenSidebar = useCallback(() => {
    setShowSelectedPanel(true);
  }, []);

  const handleChatWithData = useCallback(() => {
    router.push(getNavigationUrl(chatUrlForDatasets(selectedDatasets)));
  }, [router, selectedDatasets]);

  return (
    <div className="relative">
      <Browse
        {...search}
        title={
          selectedCollection
            ? collectionTitle || "Browse Datasets"
            : "All datasets"
        }
        subtitle={
          selectedCollection
            ? isCustomCollection
              ? "List of your datasets"
              : `Filtered by collection`
            : "List of all datasets"
        }
        showSelectAll={true}
        showAddButton={true}
        showSearchAndFilters={!selectedCollection}
        selectedDatasets={selectedDatasets}
        onSelectedDatasetsChange={setSelectedDatasets}
        selectedPackageIds={selectedPackageIds}
        onPackageSelect={handlePackageSelect}
        onPackageDeselect={handlePackageDeselect}
        onDeselectAll={handleDeselectAll}
        showSelectedPanel={showSelectedPanel}
        onCloseSidebar={handleCloseSidebar}
        onReopenSidebar={handleReopenSidebar}
        onChatWithData={handleChatWithData}
        isCustomCollection={isCustomCollection || false}
        collectionName={
          selectedCollection && isCustomCollection ? collectionTitle || "" : ""
        }
        collectionId={
          selectedCollection && isCustomCollection ? selectedCollection : ""
        }
      />
    </div>
  );
}
