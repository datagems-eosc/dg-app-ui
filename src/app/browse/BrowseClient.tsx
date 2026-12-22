"use client";

import {
  redirect,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";
import React, { useCallback, useState } from "react";
import Browse from "@/components/Browse";
import DashboardLayout from "@/components/DashboardLayout";
import { APP_ROUTES } from "@/config/appUrls";
import { useCollections } from "@/contexts/CollectionsContext";
import { useApi } from "@/hooks/useApi";
import { useChatWithDatasets } from "@/hooks/useChatWithDatasets";
import { useDatasetSearch } from "@/hooks/useDatasetSearch";
import { useBrowseHandoff } from "./useBrowseHandoff";

export default function BrowseClient() {
  const { sessionPrincipalId, authAvailability } = useApi();
  const searchParams = useSearchParams();
  const selectedCollection = searchParams.get("collection");
  if (selectedCollection && searchParams.get("isCustom") === "true") {
    return redirect(
      /^[a-zA-Z0-9_-]+$/.test(selectedCollection)
        ? APP_ROUTES.COLLECTIONS.CUSTOM(selectedCollection)
        : APP_ROUTES.COLLECTIONS.ROOT,
    );
  }

  return (
    <DashboardLayout>
      {sessionPrincipalId ? (
        <BrowseDatasets
          key={JSON.stringify([sessionPrincipalId, selectedCollection])}
          selectedCollection={selectedCollection}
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
  handoffId,
}: {
  selectedCollection: string | null;
  handoffId: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const handoff = useBrowseHandoff(handoffId, pathname, router);
  const chatWithDatasets = useChatWithDatasets();
  const search = useDatasetSearch({
    scope: selectedCollection
      ? {
          kind: "collection",
          id: selectedCollection,
        }
      : { kind: "all" },
    handoff,
  });
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>([]);
  const [selectedPackageIds, setSelectedPackageIds] = useState<string[]>([]);
  const [showSelectedPanel, setShowSelectedPanel] = useState(false);
  const { collections } = useCollections();

  const collectionDisplayName = React.useMemo(() => {
    if (!selectedCollection) return null;
    const found = collections.find((c) => c.id === selectedCollection);
    return found && typeof found.name === "string"
      ? String(found.name).replace(/ Collection$/i, "")
      : null;
  }, [selectedCollection, collections]);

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
    chatWithDatasets(selectedDatasets);
  }, [chatWithDatasets, selectedDatasets]);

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
          selectedCollection ? "Filtered by collection" : "List of all datasets"
        }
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
      />
    </div>
  );
}
