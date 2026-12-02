"use client";

import { useEffect, useRef, useState } from "react";
import { profilerRegistry } from "@/data/profilerDatasets";
import { useApi } from "@/hooks/useApi";
import { logWarn } from "@/lib/logger";
import { applyProfileCoverage } from "@/lib/profilerCoverage";
import type { ProfiledDataset } from "@/types/profiler";

export interface ProfiledDatasetsState {
  datasets: ProfiledDataset[];
  /** True while the live profiles are being fetched. The static fallbacks are
   * shown in the meantime, so the table is never empty. */
  loading: boolean;
}

/**
 * Loads the datasets the streaming interval profiler covers. Static fallbacks
 * render immediately; for each `live` dataset the hook fetches its profile from
 * the Gateway (`getDatasetById(..., ["profileRaw"])`) and overlays the real
 * coverage. A failed or unauthenticated read keeps that dataset's fallback.
 */
export function useProfiledDatasets(): ProfiledDatasetsState {
  const { getDatasetById } = useApi();
  const [datasets, setDatasets] = useState<ProfiledDataset[]>(() =>
    profilerRegistry.map((entry) => entry.fallback),
  );
  const [loading, setLoading] = useState(true);

  const getDatasetByIdRef = useRef(getDatasetById);
  getDatasetByIdRef.current = getDatasetById;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    (async () => {
      const resolved = await Promise.all(
        profilerRegistry.map(async (entry) => {
          if (!entry.live) return entry.fallback;
          try {
            const dataset = await getDatasetByIdRef.current(
              entry.fallback.id,
              ["profileRaw"],
              { signal: controller.signal },
            );
            return applyProfileCoverage(entry.fallback, dataset?.profileRaw);
          } catch (error) {
            logWarn("useProfiledDatasets: live profile unavailable", {
              datasetId: entry.fallback.id,
              error,
            });
            return entry.fallback;
          }
        }),
      );

      if (active) {
        setDatasets(resolved);
        setLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  return { datasets, loading };
}
