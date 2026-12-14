"use client";

import { useEffect, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { loadGlobalPermissions } from "@/lib/chatSelection/globalPermissions";

interface Answer {
  principalId: string | null;
  permissions: string[] | null;
}

export interface GlobalPermissionsState {
  permissions: string[] | null | undefined;
  settled: boolean;
}

export function useGlobalPermissions(): GlobalPermissionsState {
  const api = useApi();
  const apiRef = useRef(api);
  apiRef.current = api;
  const principalId = api.sessionPrincipalId ?? null;
  const [answer, setAnswer] = useState<Answer>();

  useEffect(() => {
    let cancelled = false;
    loadGlobalPermissions(apiRef.current, principalId).then((permissions) => {
      if (!cancelled) setAnswer({ principalId, permissions });
    });
    return () => {
      cancelled = true;
    };
  }, [principalId]);

  const current = answer?.principalId === principalId ? answer : undefined;
  return { permissions: current?.permissions, settled: current !== undefined };
}
