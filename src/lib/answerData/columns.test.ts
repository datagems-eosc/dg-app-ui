import { describe, expect, it } from "vitest";
import { columnLabel, isTimeColumnName, temperatureUnit } from "./columns";

describe("temperatureUnit", () => {
  it("reads Celsius from a temperature column that names it", () => {
    expect(temperatureUnit("avg_tmean_celsius")).toBe("°C");
    expect(temperatureUnit("min_tmin_celsius")).toBe("°C");
    expect(temperatureUnit("lowest_temperature_celsius")).toBe("°C");
    expect(temperatureUnit("avg_temperature_degC")).toBe("°C");
  });

  it("reads Kelvin the same way", () => {
    expect(temperatureUnit("tmean_kelvin")).toBe("K");
  });

  it("gives no unit when the name does not say one", () => {
    expect(temperatureUnit("avg_tmean")).toBeNull();
    expect(temperatureUnit("t2m")).toBeNull();
  });

  it("gives no unit for a column that is not a temperature", () => {
    expect(temperatureUnit("population")).toBeNull();
    expect(temperatureUnit("celsius_count")).toBeNull();
  });
});

describe("isTimeColumnName", () => {
  it("accepts the time column names the services use", () => {
    for (const name of ["time", "timestamp", "date", "day", "Date"]) {
      expect(isTimeColumnName(name)).toBe(true);
    }
  });

  it("rejects other names", () => {
    expect(isTimeColumnName("updated")).toBe(false);
    expect(isTimeColumnName("days")).toBe(false);
  });
});

describe("columnLabel", () => {
  it("shows the unit for a temperature column", () => {
    expect(columnLabel("avg_tmean_celsius")).toBe("Avg tmean (°C)");
    expect(columnLabel("min_tmin_celsius")).toBe("Min tmin (°C)");
    expect(columnLabel("tmean_kelvin")).toBe("Tmean (K)");
  });

  it("turns other names into words", () => {
    expect(columnLabel("grid_cells")).toBe("Grid cells");
    expect(columnLabel("date")).toBe("Date");
    expect(columnLabel("stationCount")).toBe("Station count");
  });

  it("keeps a name with no word characters as returned", () => {
    expect(columnLabel("?column?")).toBe("Column");
    expect(columnLabel("__")).toBe("__");
  });
});

describe("names that match built-in object properties", () => {
  it("treats constructor as an ordinary word", () => {
    expect(columnLabel("constructor")).toBe("Constructor");
    expect(temperatureUnit("temp_constructor")).toBeNull();
  });
});
