"use client";

import { Button } from "@ui/Button";
import { getAccountManagementUrl } from "@/config/appUrls";

type UserData = {
  name: string;
  surname: string;
  email: string;
  profilePicture?: string | null;
};

interface Props {
  userData: UserData;
}

export default function PersonalSettingsSection({ userData }: Props) {
  const fullName = `${userData.name} ${userData.surname}`.trim();
  const initials =
    `${userData.name?.[0] || ""}${userData.surname?.[0] || ""}`.toUpperCase();
  const accountUrl = getAccountManagementUrl();
  const handleOpenAccount = () => {
    if (!accountUrl) return;
    window.open(accountUrl, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
      <div className="flex min-w-0 items-center gap-4 wrap-anywhere">
        <div className="w-10 h-10 shrink-0 rounded-full overflow-hidden bg-slate-200">
          {userData.profilePicture ? (
            <img
              src={userData.profilePicture}
              alt={fullName || "User"}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[12px] font-medium text-gray-650">
              {initials}
            </div>
          )}
        </div>
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <div className="text-[16px] font-semibold leading-[150%] text-gray-750">
              {fullName || "User"}
            </div>
            <div className="h-6 px-3 rounded-full bg-emerald-50 text-emerald-800 text-[12px] font-medium leading-[150%] tracking-[0.12px] flex items-center">
              User
            </div>
          </div>
          <div className="text-[12px] leading-[150%] text-gray-650 tracking-[0.12px]">
            {userData.email}
          </div>
        </div>
      </div>
      <Button
        variant="outline"
        className="h-10 px-4 w-full sm:w-auto"
        onClick={handleOpenAccount}
        disabled={!accountUrl}
      >
        Open account settings
      </Button>
    </div>
  );
}
