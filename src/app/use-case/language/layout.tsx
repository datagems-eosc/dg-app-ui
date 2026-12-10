import DashboardLayout from "@/components/DashboardLayout";
import { FeatureFlagGuard } from "@/components/FeatureFlagGuard";
import { LanguageRunProvider } from "./LanguageRunProvider";
import LanguageTabBar from "./LanguageTabBar";

export default function LanguageWorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <DashboardLayout>
      <FeatureFlagGuard flag="useCaseLanguage">
        <LanguageRunProvider>
          <div className="flex flex-col min-h-[calc(100vh-56px)]">
            <LanguageTabBar />
            <div className="flex-1">{children}</div>
          </div>
        </LanguageRunProvider>
      </FeatureFlagGuard>
    </DashboardLayout>
  );
}
