"use client";

import { useEffect, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { loadGlobalPermissions } from "@/lib/chatSelection/globalPermissions";

interface Answer {
  principalId: string | null;
  permissions: string[] | null;
}

export interface GlobalPermissionsState {
  /** `undefined` until answered, `null` when the request failed. */
  permissions: string[] | null | undefined;
  settled: boolean;
}

/** The signed-in user's global permissions, fetched once per session (D9). */
export function useGlobalPermissions(): GlobalPermissionsState {
  const api = useApi();
  // useApi returns a new object on every render; keep the latest without
  // making it an effect dependency.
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
