"use client";

import DashboardLayout from "@/components/DashboardLayout";
import { ProfilerDatasetsView } from "@/components/ProfilerDatasets";
import { useProfiledDatasets } from "@/hooks/useProfiledDatasets";

export default function ProfilerClient() {
  const { datasets } = useProfiledDatasets();

  return (
    <DashboardLayout>
      <ProfilerDatasetsView datasets={datasets} />
    </DashboardLayout>
  );
}
