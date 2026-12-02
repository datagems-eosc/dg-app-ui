import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { ProfiledDataset } from "@/types/profiler";
import { summarizeProfiledDatasets } from "@/types/profiler";
import ProfilerDatasetsView from "./ProfilerDatasetsView";

const datasets: ProfiledDataset[] = [
  {
    id: "noa-1",
    streamName: "ds_weather_stream",
    title: "On-line meteorological data — METEO-NOA",
    category: "Weather",
    shape: "single-table",
    status: "profiled",
    columnsProfiled: 6,
    stations: 550,
    recordsComputed: 3306,
    lastProfiledAt: "2026-12-02T03:00:00Z",
  },
  {
    id: "emy-1",
    streamName: "ds_emy_stream",
    title: "HNMS/EMY station network",
    category: "Weather",
    shape: "per-station",
    status: "pending",
    columnsProfiled: 58,
    stations: 76,
    recordsComputed: 0,
    note: "Awaiting onboarding.",
  },
];

function row(name: RegExp) {
  return screen.getByRole("row", { name });
}

describe("ProfilerDatasetsView", () => {
  it("renders every covered dataset with its stream name", () => {
    render(<ProfilerDatasetsView datasets={datasets} />);

    expect(
      screen.getByRole("heading", { name: "Real-time Profiler" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("On-line meteorological data — METEO-NOA"),
    ).toBeInTheDocument();
    expect(screen.getByText("HNMS/EMY station network")).toBeInTheDocument();
    expect(screen.getByText("ds_emy_stream")).toBeInTheDocument();
  });

  it("summarizes totals across datasets", () => {
    render(<ProfilerDatasetsView datasets={datasets} />);

    // Columns profiled = 6 + 58, Stations = 550 + 76.
    expect(screen.getByText("64")).toBeInTheDocument();
    expect(screen.getByText("626")).toBeInTheDocument();
  });

  it("filters by status", async () => {
    const user = userEvent.setup();
    render(<ProfilerDatasetsView datasets={datasets} />);

    await user.click(screen.getByRole("button", { name: "Pending" }));

    expect(screen.getByText("HNMS/EMY station network")).toBeInTheDocument();
    expect(
      screen.queryByText("On-line meteorological data — METEO-NOA"),
    ).not.toBeInTheDocument();
  });

  it("filters by free-text search over title, stream and id", async () => {
    const user = userEvent.setup();
    render(<ProfilerDatasetsView datasets={datasets} />);

    await user.type(screen.getByRole("searchbox"), "emy");

    expect(screen.getByText("HNMS/EMY station network")).toBeInTheDocument();
    expect(
      screen.queryByText("On-line meteorological data — METEO-NOA"),
    ).not.toBeInTheDocument();
  });

  it("links each dataset to its details page", () => {
    render(<ProfilerDatasetsView datasets={datasets} />);

    const noaRow = row(/METEO-NOA/);
    expect(within(noaRow).getByRole("link", { name: /Open/ })).toHaveAttribute(
      "href",
      "/datasets/noa-1",
    );
  });

  it("shows an empty state when nothing matches", async () => {
    const user = userEvent.setup();
    render(<ProfilerDatasetsView datasets={datasets} />);

    await user.type(screen.getByRole("searchbox"), "no-such-dataset");

    expect(
      screen.getByText("No datasets match the current filters."),
    ).toBeInTheDocument();
  });
});

describe("summarizeProfiledDatasets", () => {
  it("counts datasets, profiled runs, columns and stations", () => {
    expect(summarizeProfiledDatasets(datasets)).toEqual({
      total: 2,
      profiled: 1,
      columnsProfiled: 64,
      stations: 626,
    });
  });

  it("returns zeros for an empty list", () => {
    expect(summarizeProfiledDatasets([])).toEqual({
      total: 0,
      profiled: 0,
      columnsProfiled: 0,
      stations: 0,
    });
  });
});
