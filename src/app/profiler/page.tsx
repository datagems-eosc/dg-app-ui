import DashboardLayout from "@/components/DashboardLayout";
import { ProfilerDatasetsView } from "@/components/ProfilerDatasets";
import ProtectedPage from "@/components/ProtectedPage";
import { getProfiledDatasets } from "@/data/profilerDatasets";

export default function ProfilerPage() {
  const datasets = getProfiledDatasets();

  return (
    <ProtectedPage>
      <DashboardLayout>
        <ProfilerDatasetsView datasets={datasets} />
      </DashboardLayout>
    </ProtectedPage>
  );
}
