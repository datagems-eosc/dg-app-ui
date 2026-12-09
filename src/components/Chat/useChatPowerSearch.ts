"use client";

import { useEffect, useMemo, useState } from "react";
import { useFeatureFlag } from "@/contexts/FeatureFlagsContext";
import type { PowerSearchGateway } from "@/lib/powerSearch/gateway";
import { usePowerSearchAccess } from "../PowerSearch/usePowerSearchAccess";

export function useChatPowerSearch({
  powerSearchGateway,
  sessionPrincipalId,
  datasetIds,
}: {
  powerSearchGateway: PowerSearchGateway;
  sessionPrincipalId: string | null;
  datasetIds: readonly string[];
}) {
  const expertModeEnabled = useFeatureFlag("expertMode");
  const [expertModePreferred, setExpertModePreferred] = useState(false);
  useEffect(() => {
    try {
      setExpertModePreferred(window.localStorage.getItem("expertMode") === "1");
    } catch {}
  }, []);

  const setExpertMode = (enabled: boolean) => {
    setExpertModePreferred(enabled);
    try {
      window.localStorage.setItem("expertMode", enabled ? "1" : "0");
    } catch {}
  };

  const powerSearchEnabled = expertModeEnabled && sessionPrincipalId !== null;
  const { access: powerSearchAccess, recheck: recheckPowerSearch } =
    usePowerSearchAccess(powerSearchGateway, datasetIds, {
      enabled: powerSearchEnabled,
    });
  const expertMode =
    powerSearchEnabled && powerSearchAccess.status === "granted"
      ? { checked: expertModePreferred, onChange: setExpertMode }
      : undefined;
  const powerSearch = useMemo(
    () =>
      powerSearchEnabled && expertModePreferred
        ? {
            access: powerSearchAccess,
            recheck: recheckPowerSearch,
            gateway: powerSearchGateway,
            datasetIds,
          }
        : null,
    [
      powerSearchEnabled,
      expertModePreferred,
      powerSearchAccess,
      recheckPowerSearch,
      powerSearchGateway,
      datasetIds,
    ],
  );
  return { expertMode, powerSearch };
}
