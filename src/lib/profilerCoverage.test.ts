import { describe, expect, it } from "vitest";
import type { ProfiledDataset } from "@/types/profiler";
import {
  applyProfileCoverage,
  summarizeDatasetProfile,
} from "./profilerCoverage";

// Single table, two columns, each with a per-station windowed statistics node —
// the shape the streaming interval profiler emits for NOA ds_weather_stream.
const WINDOWED_GRAPH = {
  nodes: [
    {
      id: "ds",
      labels: ["sc:Dataset"],
      properties: { name: "ds_weather_stream" },
    },
    { id: "file1", labels: ["cr:FileObject"], properties: { name: "weather" } },
    { id: "rs", labels: ["cr:RecordSet"], properties: { name: "weather" } },
    {
      id: "col1",
      labels: ["Column", "cr:Field"],
      properties: { name: "temp_out" },
    },
    { id: "col2", labels: ["Column", "cr:Field"], properties: { name: "bar" } },
    {
      id: "s1",
      labels: ["Statistics", "dg:ColumnStatistics"],
      properties: {
        scopeType: "station",
        scopeId: "AGN",
        windowStart: "2026-11-25T03:00:00Z",
        windowEnd: "2026-12-02T03:00:00Z",
        mean: 12.3,
      },
    },
    {
      id: "s2",
      labels: ["Statistics", "dg:ColumnStatistics"],
      properties: {
        scopeType: "station",
        scopeId: "THES",
        windowStart: "2026-11-24T03:00:00Z",
        windowEnd: "2026-12-02T03:00:00Z",
        mean: 1013,
      },
    },
  ],
  edges: [
    { from: "ds", to: "file1", labels: ["distribution"] },
    { from: "ds", to: "rs", labels: ["recordSet"] },
    { from: "rs", to: "col1", labels: ["field"] },
    { from: "rs", to: "col2", labels: ["field"] },
    { from: "col1", to: "file1", labels: ["source/fileObject"] },
    { from: "col2", to: "file1", labels: ["source/fileObject"] },
    { from: "col1", to: "s1", labels: ["statistics"] },
    { from: "col2", to: "s2", labels: ["statistics"] },
  ],
};

describe("summarizeDatasetProfile", () => {
  it("returns null for a non-graph value", () => {
    expect(summarizeDatasetProfile(null)).toBeNull();
    expect(summarizeDatasetProfile("nope")).toBeNull();
    expect(summarizeDatasetProfile({ foo: 1 })).toBeNull();
  });

  it("derives profiled coverage, stations and window from a windowed graph", () => {
    expect(summarizeDatasetProfile(WINDOWED_GRAPH)).toEqual({
      status: "profiled",
      shape: "single-table",
      columnsProfiled: 2,
      stations: 2,
      recordsComputed: 2,
      window: { start: "2026-11-24T03:00:00Z", end: "2026-12-02T03:00:00Z" },
    });
  });

  it("accepts a JSON string graph", () => {
    expect(
      summarizeDatasetProfile(JSON.stringify(WINDOWED_GRAPH))?.status,
    ).toBe("profiled");
  });

  it("treats a graph with no statistics as pending", () => {
    const graph = {
      nodes: [
        { id: "col1", labels: ["cr:Field"], properties: { name: "x" } },
        { id: "rs", labels: ["cr:RecordSet"] },
      ],
      edges: [{ from: "rs", to: "col1", labels: ["field"] }],
    };
    expect(summarizeDatasetProfile(graph)).toMatchObject({
      status: "pending",
      columnsProfiled: 0,
      stations: 0,
    });
  });

  it("marks multiple record sets as per-station and counts them as stations", () => {
    const graph = {
      nodes: [
        { id: "fA", labels: ["cr:FileObject"] },
        { id: "fB", labels: ["cr:FileObject"] },
        { id: "rsA", labels: ["cr:RecordSet"] },
        { id: "rsB", labels: ["cr:RecordSet"] },
        { id: "cA", labels: ["cr:Field"] },
        { id: "cB", labels: ["cr:Field"] },
        { id: "stA", labels: ["dg:ColumnStatistics"], properties: { mean: 1 } },
        { id: "stB", labels: ["dg:ColumnStatistics"], properties: { mean: 2 } },
      ],
      edges: [
        { from: "cA", to: "stA", labels: ["statistics"] },
        { from: "cB", to: "stB", labels: ["statistics"] },
      ],
    };
    expect(summarizeDatasetProfile(graph)).toMatchObject({
      status: "profiled",
      shape: "per-station",
      columnsProfiled: 2,
      stations: 2,
    });
  });
});

const base: ProfiledDataset = {
  id: "noa",
  streamName: "ds_weather_stream",
  title: "NOA",
  category: "Weather",
  shape: "single-table",
  status: "pending",
  columnsProfiled: 0,
  stations: 0,
  recordsComputed: 0,
  note: "placeholder",
};

describe("applyProfileCoverage", () => {
  it("overlays real coverage onto the static base and clears the note", () => {
    const merged = applyProfileCoverage(base, WINDOWED_GRAPH);
    expect(merged).toMatchObject({
      id: "noa",
      title: "NOA",
      status: "profiled",
      columnsProfiled: 2,
      stations: 2,
      recordsComputed: 2,
      lastProfiledAt: "2026-12-02T03:00:00Z",
    });
    expect(merged.note).toBeUndefined();
  });

  it("keeps the static base when the profile has no statistics", () => {
    expect(applyProfileCoverage(base, { nodes: [], edges: [] })).toEqual(base);
    expect(applyProfileCoverage(base, null)).toEqual(base);
  });
});
