"use client";

import { Menu, PanelLeftOpen, Plus } from "lucide-react";
import Link from "next/link";
import { useFeatureFlag } from "@/contexts/FeatureFlagsContext";
import { Button } from "./Button";
import { Logo } from "./Logo";
import { UserProfileDropdown } from "./UserProfileDropdown";

interface MainHeaderProps {
  toggleRef?: React.Ref<HTMLButtonElement>;
  isMobile: boolean;
  isSidebarOpen: boolean;
  session: any;
  onToggleSidebar: () => void;
  onLogout: () => void;
}

export function MainHeader({
  toggleRef,
  isMobile,
  isSidebarOpen,
  session,
  onToggleSidebar,
  onLogout,
}: MainHeaderProps) {
  const datasetOnboardingEnabled = useFeatureFlag("datasetOnboarding");

  return (
    <header className="sticky top-0 z-40 sm:z-50 bg-white border-b border-gray-200 h-18">
      <div className="h-full px-4 md:px-6 flex gap-3 justify-between items-center">
        <div className="shrink-0 overflow-clip p-1 -m-1" inert={isSidebarOpen}>
          <div
            className={`flex w-max items-center gap-4 transition-[margin-left,opacity] duration-300 ease-in-out motion-reduce:transition-none ${
              isSidebarOpen ? "opacity-0" : "opacity-100"
            } ${isSidebarOpen && !isMobile ? "-ml-80" : "ml-0"}`}
          >
            <button
              ref={toggleRef}
              onClick={onToggleSidebar}
              className={`hover:bg-gray-100 transition-colors ${isMobile ? "rounded-lg border border-gray-300 p-1" : "p-2 rounded-md"}`}
              aria-label="Open sidebar"
            >
              {isMobile ? (
                <Menu strokeWidth={1.25} className="w-5 h-5 text-icon" />
              ) : (
                <PanelLeftOpen
                  strokeWidth={1.25}
                  className="w-5 h-5 text-icon"
                />
              )}
            </button>
            <Logo isMobile={isMobile} />
          </div>
        </div>

        {/* Right side - Onboard Dataset button and User info */}
        <div className="flex min-w-0 items-center gap-4">
          {datasetOnboardingEnabled && (
            <Link href="/datasets/add" className="shrink-0">
              <Button
                variant="primary"
                size="md"
                className="flex items-center gap-2"
              >
                <Plus
                  strokeWidth={1.25}
                  className="w-4 h-4 !stroke-slate-450"
                />
                {!isMobile && (
                  <span className="whitespace-nowrap">Onboard Dataset</span>
                )}
              </Button>
            </Link>
          )}

          <UserProfileDropdown
            session={session}
            isMobile={isMobile}
            onLogout={onLogout}
          />
        </div>
      </div>
    </header>
  );
}
