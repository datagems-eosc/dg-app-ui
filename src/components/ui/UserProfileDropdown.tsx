"use client";

import { Bell, LogOut, Settings } from "lucide-react";
import { APP_ROUTES } from "@/config/appUrls";
import { useFeatureFlag } from "@/contexts/FeatureFlagsContext";
import { createUrl } from "@/lib/utils";
import { Avatar } from "./Avatar";
import { Dropdown, DropdownItem } from "./Dropdown";

interface UserProfileDropdownProps {
  session: any;
  isMobile?: boolean;
  onLogout: () => void;
}

export function UserProfileDropdown({
  session,
  isMobile = false,
  onLogout,
}: UserProfileDropdownProps) {
  const notificationEnabled = useFeatureFlag("notification");

  return (
    <div className="flex min-w-0 items-center gap-3">
      <Bell
        className={`w-5 h-5 text-icon ${notificationEnabled ? "" : "hidden"}`}
      />

      {/* Profile Dropdown */}
      <Dropdown
        trigger={
          <div className="flex min-w-0 items-center gap-2">
            <Avatar
              src={undefined}
              name={session?.user?.name || ""}
              email={session?.user?.email || ""}
              size="smPlus"
              className={isMobile ? "w-9 h-9 flex-shrink-0" : ""}
            />
            {!isMobile && (
              <div className="flex min-w-0 flex-col items-start">
                <div className="max-w-full truncate text-body-14-medium text-gray-750">
                  {session?.user?.name}
                </div>
                <div
                  title={session?.user?.email}
                  className="max-w-full truncate text-descriptions-12-regular tracking-1p text-gray-650"
                >
                  {session?.user?.email}
                </div>
              </div>
            )}
          </div>
        }
      >
        <DropdownItem
          href={createUrl(APP_ROUTES.SETTINGS)}
          icon={<Settings className="w-4 h-4 text-icon" />}
        >
          Settings
        </DropdownItem>
        <DropdownItem
          onClick={onLogout}
          icon={<LogOut className="w-4 h-4 text-icon" />}
        >
          Logout
        </DropdownItem>
      </Dropdown>
    </div>
  );
}
