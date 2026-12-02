import { type ProfileGraph, parseProfileRaw } from "@/lib/datasetProfile";
import type {
  DatasetShape,
  ProfiledDataset,
  ProfilingStatus,
} from "@/types/profiler";

/**
 * Derives a dataset's profiler-coverage summary from its `profileRaw` MOMA
 * graph — the same graph the dataset details page reads (see
 * `@/lib/datasetProfile`). The streaming interval profiler writes
 * `dg:ColumnStatistics` nodes linked to each `cr:Field` by a `statistics` edge;
 * for a windowed, per-station run those nodes also carry `windowStart`/
 * `windowEnd` and `scopeType`/`scopeId`. This reads what is present and leaves
 * the rest to the caller's static fallback, so the view works whether or not a
 * dataset has been profiled yet.
 */

const LABEL_RECORDSET = "cr:RecordSet";
const LABEL_FILE = "cr:FileObject";
const LABEL_STATISTICS = "dg:ColumnStatistics";
const EDGE_STATISTICS = "statistics";

type GraphNode = NonNullable<ProfileGraph["nodes"]>[number];
type GraphEdge = NonNullable<ProfileGraph["edges"]>[number];

export interface ProfileCoverage {
  status: ProfilingStatus;
  shape: DatasetShape;
  columnsProfiled: number;
  stations: number;
  recordsComputed: number;
  window?: { start: string; end: string };
}

function hasLabel(node: GraphNode, label: string): boolean {
  return Array.isArray(node.labels) && node.labels.includes(label);
}

function edgeHasType(edge: GraphEdge, type: string): boolean {
  return Array.isArray(edge.labels) && edge.labels.includes(type);
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function summarizeDatasetProfile(raw: unknown): ProfileCoverage | null {
  const graph = parseProfileRaw(raw);
  if (!graph) return null;

  const nodes = graph.nodes ?? [];
  const edges = graph.edges ?? [];

  const statsNodeIds = new Set(
    nodes
      .filter((node) => node.id && hasLabel(node, LABEL_STATISTICS))
      .map((node) => node.id as string),
  );
  const statsNodeById = new Map(
    nodes
      .filter((node) => node.id && statsNodeIds.has(node.id))
      .map((node) => [node.id as string, node]),
  );

  // A column is "profiled" when it is the source of a `statistics` edge whose
  // target is an actual statistics node.
  const profiledColumns = new Set<string>();
  const usedStatsNodes = new Set<string>();
  for (const edge of edges) {
    if (
      edgeHasType(edge, EDGE_STATISTICS) &&
      edge.from &&
      edge.to &&
      statsNodeIds.has(edge.to)
    ) {
      profiledColumns.add(edge.from);
      usedStatsNodes.add(edge.to);
    }
  }

  const recordSetCount = nodes.filter((node) =>
    hasLabel(node, LABEL_RECORDSET),
  ).length;
  const fileCount = nodes.filter((node) => hasLabel(node, LABEL_FILE)).length;
  const shape: DatasetShape =
    Math.max(recordSetCount, fileCount) > 1 ? "per-station" : "single-table";

  // Station count and window come from the statistics nodes' scope/window
  // properties when the profiler emitted them. Fall back to the record-set
  // count for per-station datasets so the figure is never silently zero.
  const stationScopes = new Set<string>();
  let windowStart: string | undefined;
  let windowEnd: string | undefined;
  for (const id of usedStatsNodes) {
    const props = statsNodeById.get(id)?.properties;
    if (!props) continue;
    if (props.scopeType === "station") {
      const scopeId = readString(props.scopeId);
      if (scopeId) stationScopes.add(scopeId);
    }
    const start = readString(props.windowStart);
    const end = readString(props.windowEnd);
    if (start && (!windowStart || start < windowStart)) windowStart = start;
    if (end && (!windowEnd || end > windowEnd)) windowEnd = end;
  }

  const stations =
    stationScopes.size > 0
      ? stationScopes.size
      : shape === "per-station"
        ? recordSetCount
        : 0;

  return {
    status: profiledColumns.size > 0 ? "profiled" : "pending",
    shape,
    columnsProfiled: profiledColumns.size,
    stations,
    recordsComputed: usedStatsNodes.size,
    window:
      windowStart && windowEnd
        ? { start: windowStart, end: windowEnd }
        : undefined,
  };
}

/**
 * Merges a dataset's static identity with the coverage derived from its live
 * profile. When the profile has no statistics yet, the static fallback is
 * returned unchanged, so a known-but-unprofiled dataset still appears.
 */
export function applyProfileCoverage(
  base: ProfiledDataset,
  raw: unknown,
): ProfiledDataset {
  const coverage = summarizeDatasetProfile(raw);
  if (!coverage || coverage.status !== "profiled") return base;
  return {
    ...base,
    status: coverage.status,
    shape: coverage.shape,
    columnsProfiled: coverage.columnsProfiled,
    stations: coverage.stations || base.stations,
    recordsComputed: coverage.recordsComputed,
    window: coverage.window ?? base.window,
    lastProfiledAt: coverage.window?.end ?? base.lastProfiledAt,
    note: undefined,
  };
}
