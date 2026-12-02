/**
 * Types for the Real-time Profiler view — an overview of the datasets covered
 * by the streaming interval profiler (the component that computes windowed,
 * per-column statistics over streaming relational datasets).
 *
 * The per-dataset statistics themselves are rendered on the dataset details
 * page (see `@/lib/datasetProfile` and the FilePreview StatisticsTab). This
 * view is the cross-dataset summary: which datasets the profiler runs on, their
 * shape, and the state of their most recent run.
 */

export type ProfilingStatus = "profiled" | "pending" | "failed" | "stale";

/**
 * How the dataset's measurements are laid out in its source database.
 * `single-table`: one table with a station column — profiled globally and per
 * station (e.g. NOA `ds_weather_stream`). `per-station`: one table per station,
 * profiled per record set (e.g. EMY/HNMS `ds_emy_stream`).
 */
export type DatasetShape = "single-table" | "per-station";

export interface ProfiledDataset {
  /** DMM dataset id — links to the dataset details page. */
  id: string;
  /** Source stream / database name, e.g. `ds_weather_stream`. */
  streamName: string;
  title: string;
  category: string;
  shape: DatasetShape;
  status: ProfilingStatus;
  /** Number of columns the profiler produced statistics for. */
  columnsProfiled: number;
  /** Number of stations covered (record sets for `per-station`, distinct
   * station ids for `single-table`). */
  stations: number;
  /** Statistics records produced by the most recent run. */
  recordsComputed: number;
  /** ISO timestamp of the most recent completed run, if any. */
  lastProfiledAt?: string;
  /** Sliding window the most recent run covered. */
  window?: { start: string; end: string };
  /** Short human note, e.g. why a dataset is still pending. */
  note?: string;
}

export interface ProfilerSummary {
  total: number;
  profiled: number;
  columnsProfiled: number;
  stations: number;
}

export function summarizeProfiledDatasets(
  datasets: ProfiledDataset[],
): ProfilerSummary {
  return datasets.reduce<ProfilerSummary>(
    (summary, dataset) => ({
      total: summary.total + 1,
      profiled: summary.profiled + (dataset.status === "profiled" ? 1 : 0),
      columnsProfiled: summary.columnsProfiled + dataset.columnsProfiled,
      stations: summary.stations + dataset.stations,
    }),
    { total: 0, profiled: 0, columnsProfiled: 0, stations: 0 },
  );
}
