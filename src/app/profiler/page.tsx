import ProtectedPage from "@/components/ProtectedPage";
import ProfilerClient from "./ProfilerClient";

export default function ProfilerPage() {
  return (
    <ProtectedPage>
      <ProfilerClient />
    </ProtectedPage>
  );
}
