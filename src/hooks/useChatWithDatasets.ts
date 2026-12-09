"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useApi } from "@/hooks/useApi";
import { chatUrlForDatasets } from "@/lib/chatSelection/handover";
import { getNavigationUrl } from "@/lib/utils";

/**
 * Opens Chat with a dataset list's selection. A long selection is kept in
 * this tab for the signed-in principal only, so it never reaches another
 * account signed in on the same tab later.
 */
export function useChatWithDatasets(): (ids: readonly string[]) => void {
  const router = useRouter();
  const { sessionPrincipalId } = useApi();
  return useCallback(
    (ids: readonly string[]) => {
      router.push(
        getNavigationUrl(chatUrlForDatasets(ids, sessionPrincipalId)),
      );
    },
    [router, sessionPrincipalId],
  );
}
