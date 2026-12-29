/**
 * Synthetic data for the Expert mode browser tests. Every value here is
 * invented; shapes follow dg-app-api `60fecca`/`3b50041`
 * (`DeconstructedDatasetAnalyticalPattern`, `AdHocQuery`, the common error
 * format) and dev observations: run errors on 11 November, dataset properties
 * and permissions on 8 December, and double-encoded preview CSV on 9 December.
 */

export const ERA5 = {
  id: "da70868b-4c1e-4f0a-9d4e-6a1b2c3d4e01",
  code: "era5-land-veneto",
  name: "ERA5-Land daily temperature, Veneto",
};
export const ARPAV = {
  id: "5b2e9c10-7a3f-4b8e-8c21-0f9e8d7c6b02",
  code: "arpav-stations",
  name: "ARPAV weather stations",
};
export const ADIGE = {
  id: "c41d7e22-3b6a-4f19-a5c8-1e2d3c4b5a03",
  code: "adige-gauges",
  name: "Adige river gauges",
};
export const DATASETS = [ERA5, ARPAV, ADIGE];

const ERA5_CONNECTION = "e5c00000-0000-4000-8000-0000000000c1";
export const FILES = {
  tmean: "e5f00000-0000-4000-8000-000000000001",
  tmin: "e5f00000-0000-4000-8000-000000000002",
  arpavStations: "a1f00000-0000-4000-8000-000000000001",
  arpavObservations: "a1f00000-0000-4000-8000-000000000002",
  arpavReadme: "a1f00000-0000-4000-8000-000000000003",
  adigeStations: "ad100000-0000-4000-8000-000000000001",
  adigeLevels: "ad100000-0000-4000-8000-000000000002",
};

const table = (id, name) => ({
  id,
  kind: 1,
  labels: ["Table", "Data", "cr:FileObject"],
  name,
  encodingFormat: "text/sql",
  containedIn: [ERA5_CONNECTION],
});
const csv = (id, name) => ({
  id,
  kind: 1,
  labels: ["CSV", "Data", "cr:FileObject"],
  name,
  encodingFormat: "text/csv",
});

export const PROPERTIES = {
  [ERA5.id]: {
    dataset: { name: ERA5.name },
    distributions: [
      {
        id: ERA5_CONNECTION,
        kind: 3,
        labels: ["RelationalDatabase", "Data", "dg:DatabaseConnection"],
        name: "era5land",
        encodingFormat: "text/sql",
      },
      table(FILES.tmean, "tmean"),
      table(FILES.tmin, "tmin"),
    ],
  },
  [ARPAV.id]: {
    dataset: { name: ARPAV.name },
    distributions: [
      csv(FILES.arpavStations, "stations.csv"),
      csv(FILES.arpavObservations, "observations_2023.csv"),
      {
        id: FILES.arpavReadme,
        kind: 1,
        labels: ["Data", "cr:FileObject"],
        name: "README.pdf",
        encodingFormat: "application/pdf",
      },
    ],
  },
  [ADIGE.id]: {
    dataset: { name: ADIGE.name },
    distributions: [
      csv(FILES.adigeStations, "stations.csv"),
      csv(FILES.adigeLevels, "water_levels.csv"),
    ],
  },
};

export const ACCOUNT = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Zoe Power",
  email: "power.user@synthetic.invalid",
  token: "synthetic-token-power",
  globalPermissions: ["BrowseDataset"],
};

export const CONVERSATION_ID = "c0c0c0c0-1111-4222-8333-444455556666";
export const QUESTION =
  "Daily mean and minimum temperature at each grid point in January 1991";
export const GENERATED_SQL = `SELECT tmean.date, tmean.lat, tmean.lon, tmean.t2m AS t2m_mean, tmin.t2m AS t2m_min
FROM tmean
JOIN tmin ON tmean.date = tmin.date AND tmean.lat = tmin.lat AND tmean.lon = tmin.lon
WHERE tmean.date BETWEEN '1991-01-01' AND '1991-01-31'
ORDER BY tmean.date, tmean.lat, tmean.lon
LIMIT 100`;

const GRID = [
  [45.4, 10.9],
  [45.4, 11.9],
  [45.5, 12.3],
  [46.1, 12.2],
];

const isoDay = (offset) =>
  new Date(Date.UTC(1991, 0, 1 + offset)).toISOString().slice(0, 10);

/** Deterministic temperatures, about right for the Veneto in January 1991. */
function gridRows(days) {
  const rows = [];
  for (let day = 1; day <= days; day += 1) {
    GRID.forEach(([lat, lon], index) => {
      const wave = Math.sin((day + index * 3) / 4);
      const mean = 2.4 + wave * 2.1 - (lat - 45.4) * 4 + index * 0.3;
      const min = mean - 4.2 - Math.cos(day / 3) * 1.1;
      rows.push([
        isoDay(day - 1),
        lat.toFixed(1),
        lon.toFixed(1),
        mean.toFixed(2),
        min.toFixed(2),
      ]);
    });
  }
  return rows;
}

const UNLIMITED_ROWS = 120;

const OBSERVATION_COLUMNS = [
  "station_id",
  "observed_at",
  ...Array.from(
    { length: 20 },
    (_, i) => `sensor_${String(i + 1).padStart(2, "0")}_reading`,
  ),
  "quality_flags",
  "operator_notes",
];

/** A wide table with long cells, for layout checks. */
function observationsCsv(limit) {
  const rows = Array.from({ length: Math.min(limit, 120) }, (_, r) => [
    STATIONS[r % STATIONS.length][0],
    `${isoDay(Math.floor(r / 24))}T${String(r % 24).padStart(2, "0")}:00:00Z`,
    ...Array.from({ length: 20 }, (_, i) =>
      (((r * 7 + i * 13) % 997) / 10).toFixed(1),
    ),
    "SENSOR_CALIBRATION_PENDING|MANUAL_REVIEW_REQUIRED|TRANSMISSION_DELAYED_BEYOND_THRESHOLD",
    `"Visited on site, cleaned the rain gauge funnel, replaced the humidity sensor filter, checked the logger clock against GPS, ""note ${r + 1}"", and logged the battery voltage."`,
  ]);
  return `${[OBSERVATION_COLUMNS, ...rows].map((row) => row.join(",")).join("\n")}\n`;
}

const ANSWER_COLUMNS = ["date", "lat", "lon", "t2m_mean", "t2m_min"];

const answerTable = (rows) => ({
  columns: ANSWER_COLUMNS.map((name, i) => ({ columnNumber: i + 1, name })),
  rows: rows.map((row, rowIndex) => ({
    rowNumber: rowIndex + 1,
    cells: row.map((value, i) => ({ column: ANSWER_COLUMNS[i], value })),
  })),
});

export const ANSWER_TABLE = answerTable(gridRows(2));

/** One grid point with typed numbers, so the answer can be charted. */
export const TIME_SERIES_TABLE = answerTable(
  gridRows(7)
    .filter((_, index) => index % GRID.length === 0)
    .map(([date, ...numbers]) => [date, ...numbers.map(Number)]),
);

const STATIONS = [
  ["VR01", "Verona Villafranca", "45.40", "10.87"],
  ["PD02", "Padova Legnaro", "45.35", "11.95"],
  ["VE03", "Venezia Cavallino", "45.47", "12.46"],
  ["BL04", "Belluno Aeroporto", "46.17", "12.25"],
];

/** The CSV a run returns, shaped by what the query reads and its LIMIT. */
export function resultCsv(query, args) {
  const reads = (file) => args.some((arg) => arg.fileObjectId === file);
  const limitMatch = /\blimit\s+(\d+)/i.exec(query);
  const limit = limitMatch ? Number(limitMatch[1]) : UNLIMITED_ROWS;
  const header = (columns) => `${columns.join(",")}\n`;
  const body = (rows) =>
    rows
      .slice(0, limit)
      .map((row) => `${row.join(",")}\n`)
      .join("");

  if (reads(FILES.arpavObservations)) return observationsCsv(limit);
  if (reads(FILES.arpavStations) || reads(FILES.adigeStations)) {
    const source = reads(FILES.adigeStations) ? "Adige" : "ARPAV";
    return (
      header(["station_id", "name", "lat", "lon", "network"]) +
      body(STATIONS.map((row) => [...row, source]))
    );
  }
  return (
    header(["date", "lat", "lon", "t2m_mean", "t2m_min"]) +
    body(gridRows(Math.ceil(limit / 4)))
  );
}
