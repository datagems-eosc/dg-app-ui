import DashboardLayout from "@/components/DashboardLayout";
import { FeatureFlagGuard } from "@/components/FeatureFlagGuard";
import ProtectedPage from "@/components/ProtectedPage";
import { LanguageRunProvider } from "./LanguageRunProvider";
import LanguageTabBar from "./LanguageTabBar";

export default function LanguageWorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <LanguageRunProvider>
      <ProtectedPage>
        <DashboardLayout>
          <FeatureFlagGuard flag="useCaseLanguage">
            <div className="flex flex-col min-h-[calc(100vh-56px)]">
              <LanguageTabBar />
              <div className="flex-1">{children}</div>
            </div>
          </FeatureFlagGuard>
        </DashboardLayout>
      </ProtectedPage>
    </LanguageRunProvider>
  );
}
