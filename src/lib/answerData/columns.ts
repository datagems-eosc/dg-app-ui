/**
 * TEMPORARY column recognition for answer tables, from the column name only:
 * the services return no column types yet, so a unit is shown only when the
 * name says it.
 *
 * In-dataset discovery plans to return a type label per column (for example
 * a Celsius temperature) next to the table. When it does, those labels
 * replace these name rules here, through `interpretAnswerData`; the table,
 * chart and panel read only its result and do not change.
 */

const TIME_COLUMN = /^(time|timestamp|date|day)$/i;
const TEMPERATURE_TOKENS = new Set([
  "tmean",
  "tavg",
  "tmin",
  "tmax",
  "temp",
  "temperature",
  "t2m",
]);
const UNIT_TOKENS: Record<string, TemperatureUnit> = {
  celsius: "°C",
  degc: "°C",
  kelvin: "K",
  degk: "K",
};

export type TemperatureUnit = "°C" | "K";

function tokens(name: string): string[] {
  return (
    name
      // "stationCount" → station_count, while "degC" and "T2M" stay whole.
      .replace(/([a-z0-9])(?=[A-Z][a-z])/g, "$1_")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
  );
}

export function isTimeColumnName(name: string): boolean {
  return TIME_COLUMN.test(name);
}

/** The unit a temperature column names, or null when it names none or is no temperature. */
export function temperatureUnit(name: string): TemperatureUnit | null {
  const parts = tokens(name);
  if (!parts.some((token) => TEMPERATURE_TOKENS.has(token))) return null;
  const unit = parts.find((token) => Object.hasOwn(UNIT_TOKENS, token));
  return unit === undefined ? null : UNIT_TOKENS[unit];
}

/** "avg_tmean_celsius" → "Avg tmean (°C)", "grid_cells" → "Grid cells". */
export function columnLabel(name: string): string {
  const parts = tokens(name);
  if (parts.length === 0) return name;
  const unit = temperatureUnit(name);
  const words = parts
    .filter((token) => !Object.hasOwn(UNIT_TOKENS, token))
    .join(" ");
  const label = words.charAt(0).toUpperCase() + words.slice(1);
  return unit ? `${label} (${unit})` : label;
}
