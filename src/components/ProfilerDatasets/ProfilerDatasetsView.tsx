"use client";

import {
  Activity,
  ArrowUpRight,
  Columns3,
  Database,
  RadioTower,
  Search,
  Table2,
} from "lucide-react";
import Link from "next/link";
import type React from "react";
import { useMemo, useState } from "react";
import { APP_ROUTES } from "@/config/appUrls";
import {
  type DatasetShape,
  type ProfiledDataset,
  type ProfilingStatus,
  summarizeProfiledDatasets,
} from "@/types/profiler";
import { StatusBadge } from "./StatusBadge";

interface ProfilerDatasetsViewProps {
  datasets: ProfiledDataset[];
}

type StatusFilter = "all" | ProfilingStatus;

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "profiled", label: "Profiled" },
  { id: "pending", label: "Pending" },
  { id: "failed", label: "Failed" },
];

const SHAPE_LABEL: Record<DatasetShape, string> = {
  "single-table": "Single table · global + per station",
  "per-station": "Per-station tables (record sets)",
};

const numberFormatter = new Intl.NumberFormat("en-US");

function formatDate(iso: string | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
}

function SummaryCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-75">
        {icon}
      </div>
      <div className="flex flex-col">
        <span className="text-H2-20-semibold text-gray-800">{value}</span>
        <span className="text-descriptions-12-medium text-gray-500">
          {label}
        </span>
      </div>
    </div>
  );
}

export default function ProfilerDatasetsView({
  datasets,
}: ProfilerDatasetsViewProps) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const summary = useMemo(
    () => summarizeProfiledDatasets(datasets),
    [datasets],
  );

  const visibleDatasets = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return datasets.filter((dataset) => {
      const matchesStatus =
        statusFilter === "all" || dataset.status === statusFilter;
      const matchesQuery =
        normalizedQuery === "" ||
        [dataset.title, dataset.streamName, dataset.id].some((field) =>
          field.toLowerCase().includes(normalizedQuery),
        );
      return matchesStatus && matchesQuery;
    });
  }, [datasets, query, statusFilter]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Activity
            className="h-6 w-6 text-blue-850"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <h1 className="text-H2-24-semibold text-gray-800">
            Real-time Profiler
          </h1>
        </div>
        <p className="text-body-14-regular text-gray-500">
          Datasets covered by the streaming interval profiler, with the state of
          their most recent windowed run.
        </p>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryCard
          label="Datasets"
          value={numberFormatter.format(summary.total)}
          icon={
            <Database className="h-5 w-5 text-blue-850" strokeWidth={1.5} />
          }
        />
        <SummaryCard
          label="Profiled"
          value={numberFormatter.format(summary.profiled)}
          icon={
            <Activity className="h-5 w-5 text-blue-850" strokeWidth={1.5} />
          }
        />
        <SummaryCard
          label="Columns profiled"
          value={numberFormatter.format(summary.columnsProfiled)}
          icon={
            <Columns3 className="h-5 w-5 text-blue-850" strokeWidth={1.5} />
          }
        />
        <SummaryCard
          label="Stations"
          value={numberFormatter.format(summary.stations)}
          icon={
            <RadioTower className="h-5 w-5 text-blue-850" strokeWidth={1.5} />
          }
        />
      </div>

      {/* Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search datasets"
            aria-label="Search datasets"
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-body-14-regular text-gray-800 placeholder:text-gray-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-850"
          />
        </div>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Filter by status"
        >
          {STATUS_FILTERS.map((filter) => {
            const isActive = statusFilter === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => setStatusFilter(filter.id)}
                className={`rounded-full px-3 py-1.5 text-descriptions-12-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-850 ${
                  isActive
                    ? "bg-blue-850 text-white"
                    : "border border-slate-200 text-gray-600 hover:bg-slate-75"
                }`}
              >
                {filter.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Table */}
      {visibleDatasets.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-body-14-regular text-gray-500">
          No datasets match the current filters.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <caption className="sr-only">
              Datasets covered by the streaming interval profiler
            </caption>
            <thead>
              <tr className="border-b border-slate-200 text-descriptions-12-medium uppercase tracking-wider text-gray-500">
                <th scope="col" className="px-4 py-3 font-medium">
                  Dataset
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Shape
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Columns
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Stations
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Records
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Last profiled
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Status
                </th>
                <th scope="col" className="px-4 py-3">
                  <span className="sr-only">Open dataset</span>
                </th>
              </tr>
            </thead>
            <tbody className="text-body-14-regular text-gray-700">
              {visibleDatasets.map((dataset) => (
                <tr
                  key={dataset.id}
                  className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50"
                >
                  <td className="px-4 py-3">
                    <div className="flex flex-col">
                      <span className="text-body-14-medium text-gray-800">
                        {dataset.title}
                      </span>
                      <span className="inline-flex items-center gap-1 text-descriptions-12-medium text-gray-400">
                        <Table2 className="h-3 w-3" aria-hidden="true" />
                        {dataset.streamName}
                      </span>
                      {dataset.note && (
                        <span className="mt-1 text-descriptions-12-medium text-amber-600">
                          {dataset.note}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {SHAPE_LABEL[dataset.shape]}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {numberFormatter.format(dataset.columnsProfiled)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {numberFormatter.format(dataset.stations)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {numberFormatter.format(dataset.recordsComputed)}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {formatDate(dataset.lastProfiledAt)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={dataset.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={APP_ROUTES.DATASET_DETAILS(dataset.id)}
                      aria-label={`Open ${dataset.title}`}
                      className="inline-flex items-center gap-1 text-body-14-medium text-blue-850 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-850"
                    >
                      Open
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
