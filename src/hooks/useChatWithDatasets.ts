"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useApi } from "@/hooks/useApi";
import { chatUrlForDatasets } from "@/lib/chatSelection/handover";
import { getNavigationUrl } from "@/lib/utils";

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
