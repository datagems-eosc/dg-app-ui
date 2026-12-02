import type { ProfiledDataset } from "@/types/profiler";

/**
 * Datasets covered by the streaming interval profiler.
 *
 * These are placeholder rows that mirror what the Gateway will return once a
 * profiler-status endpoint exists — the same way `@/data/dataset` stands in for
 * the dataset catalogue. Keep the shape in sync with `ProfiledDataset` so the
 * view can switch to live data without changing the components.
 */
export const profiledDatasets: ProfiledDataset[] = [
  {
    id: "3166e649-54c1-4ebf-904e-de9a46cb1b18",
    streamName: "ds_weather_stream",
    title: "On-line meteorological data — METEO-NOA",
    category: "Weather",
    shape: "single-table",
    status: "profiled",
    columnsProfiled: 6,
    stations: 550,
    recordsComputed: 3306,
    lastProfiledAt: "2026-12-02T03:00:00Z",
    window: { start: "2026-11-25T03:00:00Z", end: "2026-12-02T03:00:00Z" },
  },
  {
    id: "b7c2f0a4-1d3e-4a8b-9f6c-2e5d7a1b0c93",
    streamName: "ds_emy_stream",
    title: "HNMS/EMY station network (76 stations)",
    category: "Weather",
    shape: "per-station",
    status: "pending",
    columnsProfiled: 58,
    stations: 76,
    recordsComputed: 0,
    note: "Awaiting DMM onboarding and ingestion of the per-station tables.",
  },
];

export function getProfiledDatasets(): ProfiledDataset[] {
  return profiledDatasets;
}

export interface ProfilerRegistryEntry {
  /**
   * When true, the view fetches this dataset's live profile from the Gateway
   * and overlays the real coverage onto `fallback`. When false (e.g. a dataset
   * that is not onboarded yet), only the static `fallback` is shown.
   */
  live: boolean;
  fallback: ProfiledDataset;
}

/**
 * The datasets the view tries to show, each with a static fallback used while
 * the live profile loads or when it cannot be read. NOA is already onboarded
 * and profiled, so it is fetched live; EMY is not onboarded yet.
 */
export const profilerRegistry: ProfilerRegistryEntry[] = [
  { live: true, fallback: profiledDatasets[0] },
  { live: false, fallback: profiledDatasets[1] },
];
