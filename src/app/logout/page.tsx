"use client";

import { signOut } from "next-auth/react";
import { useEffect } from "react";
import { clearSignedInSessionData } from "@/lib/clearSignedInSessionData";
import { getNavigationUrl } from "@/lib/utils";

export default function LogoutPage() {
  useEffect(() => {
    clearSignedInSessionData();
    signOut({ callbackUrl: getNavigationUrl("/") });
  }, []);

  return (
    <div className="flex justify-center items-center h-screen">
      <span className="text-lg text-gray-700">Logging out...</span>
    </div>
  );
}
