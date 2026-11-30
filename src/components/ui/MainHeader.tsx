"use client";

import { Menu, PanelLeftOpen, Plus } from "lucide-react";
import Link from "next/link";
import { useFeatureFlag } from "@/contexts/FeatureFlagsContext";
import { Button } from "./Button";
import { Logo } from "./Logo";
import { UserProfileDropdown } from "./UserProfileDropdown";

interface MainHeaderProps {
  isMobile: boolean;
  isSidebarOpen: boolean;
  session: any;
  onToggleSidebar: () => void;
  onLogout: () => void;
}

export function MainHeader({
  isMobile,
  isSidebarOpen,
  session,
  onToggleSidebar,
  onLogout,
}: MainHeaderProps) {
  const datasetOnboardingEnabled = useFeatureFlag("datasetOnboarding");

  return (
    <header className="sticky top-0 z-50 bg-white border-b border-gray-200 h-18">
      <div
        className={`h-full px-4 md:px-6 flex ${
          isSidebarOpen ? "justify-end" : "justify-between"
        } items-center`}
      >
        {/* Left side - Logo and toggle when sidebar is closed */}
        {!isSidebarOpen && (
          <div
            className={`flex items-center gap-4 transition-all duration-300 ${
              isSidebarOpen ? "opacity-0 pointer-events-none" : "opacity-100"
            }`}
          >
            <button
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
        )}

        {/* Right side - Add Dataset button and User info */}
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
                  <span className="whitespace-nowrap">Add Dataset</span>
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
