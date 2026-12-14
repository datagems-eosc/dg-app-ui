"use client";

import { useMemo } from "react";
import { useFeatureFlag } from "@/contexts/FeatureFlagsContext";
import type { PowerSearchGateway } from "@/lib/powerSearch/gateway";
import { usePowerSearchAccess } from "../PowerSearch/usePowerSearchAccess";

/**
 * SQL editing in Chat: offered when the Expert mode flag is on and someone is
 * signed in; whether this user may edit is read from the Gateway for the
 * current selection. Null when editing is not offered at all.
 */
export function useChatPowerSearch({
  powerSearchGateway,
  sessionPrincipalId,
  datasetIds,
}: {
  powerSearchGateway: PowerSearchGateway;
  sessionPrincipalId: string | null;
  datasetIds: readonly string[];
}) {
  const enabled = useFeatureFlag("expertMode") && sessionPrincipalId !== null;
  const { access, recheck } = usePowerSearchAccess(
    powerSearchGateway,
    datasetIds,
    {
      enabled,
    },
  );
  const powerSearch = useMemo(
    () =>
      enabled
        ? { access, recheck, gateway: powerSearchGateway, datasetIds }
        : null,
    [enabled, access, recheck, powerSearchGateway, datasetIds],
  );
  return { powerSearch };
}
