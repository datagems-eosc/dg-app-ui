"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import AddDatasetForm from "@/components/AddDatasetForm";
import EditDatasetForm from "@/components/AddDatasetForm/EditDatasetForm";
import DashboardLayout from "@/components/DashboardLayout";
import { FeatureFlagGuard } from "@/components/FeatureFlagGuard";

export default function AddDatasetPage() {
  return (
    <DashboardLayout>
      <Suspense fallback={null}>
        <DatasetFormContent />
      </Suspense>
    </DashboardLayout>
  );
}

function DatasetFormContent() {
  const datasetId = useSearchParams().get("datasetId");
  const [isMounted, setIsMounted] = useState(false);
  // Flags and session can resolve before this Suspense boundary hydrates.
  useEffect(() => setIsMounted(true), []);
  if (!isMounted) return null;

  if (datasetId !== null) {
    return (
      <FeatureFlagGuard flag="datasetMetadataEdit">
        <div className="mx-auto max-w-5xl px-4 py-4 sm:px-6 sm:py-6 lg:py-10">
          <div className="mb-6 sm:mb-8">
            <h1 className="text-H2-32-semibold text-gray-750">
              Edit dataset metadata
            </h1>
          </div>
          <EditDatasetForm datasetId={datasetId} />
        </div>
      </FeatureFlagGuard>
    );
  }

  return (
    <FeatureFlagGuard flag="datasetOnboarding">
      <div className="max-w-5xl mx-auto relative transition-all duration-500 ease-out py-4 sm:py-6 lg:py-10 px-4 sm:px-6">
        <div className="mb-6 sm:mb-8">
          <h1 className="text-H2-32-semibold text-gray-750">Add new dataset</h1>
          <p className="text-body-16-regular text-gray-650 mt-2">
            Fill in the details and upload your dataset
          </p>
        </div>

        <AddDatasetForm />
      </div>
    </FeatureFlagGuard>
  );
}
