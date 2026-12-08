/**
 * Synthetic data for the Expert mode browser tests. Every value here is
 * invented; shapes follow dg-app-api `60fecca`/`3b50041`
 * (`DeconstructedDatasetAnalyticalPattern`, `AdHocQuery`, the common error
 * format), the dev run of 11 November (preview = CSV text as one JSON string,
 * 424 for a failed run, 401 code 101 for a refusal) and the dev reads of
 * 8 December 2026 (properties labels and parent links; dataset permissions
 * null for an administrator; errors still in the older format on dev).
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
  tmax: "e5f00000-0000-4000-8000-000000000003",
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
      table(FILES.tmax, "tmax"),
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

export const ACCOUNTS = {
  power: {
    key: "power",
    label: "Power user (grant on each dataset)",
    id: "11111111-1111-4111-8111-111111111111",
    name: "Zoe Power",
    email: "power.user@synthetic.invalid",
    token: "synthetic-token-power",
    globalPermissions: ["BrowseDataset"],
    powerDatasets: [ERA5.id, ARPAV.id, ADIGE.id],
  },
  admin: {
    key: "admin",
    label: "Administrator (global permission)",
    id: "22222222-2222-4222-8222-222222222222",
    name: "Ada Admin",
    email: "admin@synthetic.invalid",
    token: "synthetic-token-admin",
    globalPermissions: ["BrowseDataset", "PowerSearchDataset"],
    powerDatasets: [],
  },
  plain: {
    key: "plain",
    label: "User without power search",
    id: "33333333-3333-4333-8333-333333333333",
    name: "Pat Plain",
    email: "plain.user@synthetic.invalid",
    token: "synthetic-token-plain",
    globalPermissions: ["BrowseDataset"],
    powerDatasets: [],
  },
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

export const FOLLOW_UP_SQL = `SELECT tmax.date, tmax.lat, tmax.lon, tmax.t2m AS t2m_max
FROM tmax
WHERE tmax.date BETWEEN '1991-07-01' AND '1991-07-31'
ORDER BY tmax.t2m DESC
LIMIT 20`;

const GRID = [
  [45.4, 10.9],
  [45.4, 11.9],
  [45.5, 12.3],
  [46.1, 12.2],
];

const isoDay = (offset) =>
  new Date(Date.UTC(1991, 0, 1 + offset)).toISOString().slice(0, 10);

/** Deterministic temperatures, about right for the Veneto in January 1991. */
export function gridRows(days = 31, offset = 0) {
  const rows = [];
  for (let day = 1; day <= days; day += 1) {
    GRID.forEach(([lat, lon], index) => {
      const wave = Math.sin((day + index * 3) / 4);
      const mean = 2.4 + offset + wave * 2.1 - (lat - 45.4) * 4 + index * 0.3;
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

/** Rows when the SQL has no LIMIT: enough to need the download. */
export const UNLIMITED_ROWS = 5000;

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

export const ANSWER_TABLE = {
  columns: ["date", "lat", "lon", "t2m_mean", "t2m_min"].map((name, i) => ({
    columnNumber: i + 1,
    name,
  })),
  rows: gridRows(2).map((row, rowIndex) => ({
    rowNumber: rowIndex + 1,
    cells: row.map((value, i) => ({
      column: ["date", "lat", "lon", "t2m_mean", "t2m_min"][i],
      value,
    })),
  })),
};

const STATIONS = [
  ["VR01", "Verona Villafranca", "45.40", "10.87"],
  ["PD02", "Padova Legnaro", "45.35", "11.95"],
  ["VE03", "Venezia Cavallino", "45.47", "12.46"],
  ["BL04", "Belluno Aeroporto", "46.17", "12.25"],
];

/** The CSV a run returns, shaped by what the query reads and its LIMIT. */
export function resultCsv(query, args) {
  const reads = (file) => args.some((arg) => arg.fileObjectId === file);
  const year = /'(\d{4})-\d{2}-\d{2}'/.exec(query)?.[1];
  const limitMatch = /\blimit\s+(\d+)/i.exec(query);
  const limit = limitMatch ? Number(limitMatch[1]) : UNLIMITED_ROWS;
  const header = (columns) => `${columns.join(",")}\n`;
  const body = (rows) =>
    rows
      .slice(0, limit)
      .map((row) => `${row.join(",")}\n`)
      .join("");

  if (year && Number(year) < 1950) {
    // ERA5-Land starts in 1950: a valid query with no rows.
    return header(["date", "lat", "lon", "t2m_mean", "t2m_min"]);
  }
  if (reads(FILES.arpavObservations)) return observationsCsv(limit);
  if (reads(FILES.arpavStations) || reads(FILES.adigeStations)) {
    const source = reads(FILES.adigeStations) ? "Adige" : "ARPAV";
    return (
      header(["station_id", "name", "lat", "lon", "network"]) +
      body(STATIONS.map((row) => [...row, source]))
    );
  }
  if (reads(FILES.tmax)) {
    const rows = gridRows(20, 24).map((row) => [
      row[0].replace("-01-", "-07-"),
      row[1],
      row[2],
      (Number(row[3]) + 6).toFixed(2),
    ]);
    return header(["date", "lat", "lon", "t2m_max"]) + body(rows);
  }
  return (
    header(["date", "lat", "lon", "t2m_mean", "t2m_min"]) +
    body(gridRows(Math.ceil(limit / 4)))
  );
}

/** A failed run in the common error format (Gateway `main`). */
export const FAILURE_BODY = {
  source: "Gateway",
  code: 104,
  visibility: "user",
  message:
    "The request could not be completed because a platform service failed.",
  correlationId: "7f3c2a91-5d4e-4b8a-9c1f-2e6d0a8b4c11",
  causes: [
    {
      statusCode: 400,
      source: "dg-task-orchestrator",
      code: "QUERY_FAILED",
      visibility: "system",
      message: "psycopg error at /srv/orchestrator/run.py:88",
    },
    {
      source: "dg-task-orchestrator",
      code: "UNKNOWN_COLUMN",
      visibility: "user",
      message: "Column tmean.t2m_avg does not exist.",
    },
  ],
};

/** A failed run as dev answers on 8 December 2026: no reason. */
export const LEGACY_FAILURE_BODY = {
  code: 104,
  error: "error communicating with underpinning service",
  correlationId: "b985fe9c-0c2b-40ba-be09-64edafac8454",
  message: { source: "TaskOrchestrator", statusCode: 500, payload: null },
};
