import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  formatAxisTime,
  formatCell,
  formatDateRange,
  formatTemperature,
  formatTime,
  formatValue,
  notPlottedNote,
} from "./format";
import { parseTimeValue, type TimeValue } from "./timeValue";

const time = (raw: string) => parseTimeValue(raw) as TimeValue;

// West of UTC, midnight-UTC dates fall on the previous local day, so any
// local-time Date API would show or parse the wrong day here.
const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "America/Los_Angeles";
});
afterAll(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

it("runs in a zone where a UTC midnight is still the previous day", () => {
  expect(new Date(Date.UTC(2020, 6, 1)).getDate()).toBe(30);
});

describe("formatTemperature", () => {
  it.each([
    [29.940360150795584, "29.9"],
    [30.96, "31.0"],
    [0, "0.0"],
    [-3.2045, "-3.2"],
    [-0.04, "0.0"],
  ])("shows %s as %s", (value, shown) => {
    expect(formatTemperature(value)).toBe(shown);
  });
});

describe("formatTime", () => {
  it("shows a date", () => {
    expect(formatTime(time("2020-07-01"))).toBe("1 Jul 2020");
  });

  it("shows a month", () => {
    expect(formatTime(time("2020-07"))).toBe("Jul 2020");
  });

  it("shows a UTC timestamp without seconds when they are zero", () => {
    expect(formatTime(time("2020-07-01T11:00:00Z"))).toBe("1 Jul 2020, 11:00");
    expect(formatTime(time("2020-07-01T14:00:00+03:00"))).toBe(
      "1 Jul 2020, 11:00",
    );
  });

  it("keeps seconds when present", () => {
    expect(formatTime(time("2020-07-01T11:00:30Z"))).toBe(
      "1 Jul 2020, 11:00:30",
    );
  });

  it("shows a zone-less timestamp exactly as returned", () => {
    expect(formatTime(time("2020-07-01 09:05"))).toBe("2020-07-01 09:05");
    expect(formatTime(time("2020-07-01T09:05:30"))).toBe("2020-07-01T09:05:30");
  });
});

describe("formatAxisTime", () => {
  it("drops the year for days and keeps it for months", () => {
    expect(formatAxisTime(time("2020-07-01"))).toBe("1 Jul");
    expect(formatAxisTime(time("2020-07"))).toBe("Jul 2020");
  });
});

describe("formatDateRange", () => {
  it("joins two dates", () => {
    expect(
      formatDateRange({ first: time("2020-07-01"), last: time("2020-07-31") }),
    ).toBe("1 Jul 2020 – 31 Jul 2020");
  });

  it("uses the dates only for timestamps", () => {
    expect(
      formatDateRange({
        first: time("2020-07-01T11:00:00Z"),
        last: time("2020-07-31T11:00:00Z"),
      }),
    ).toBe("1 Jul 2020 – 31 Jul 2020");
  });

  it("shows one date once", () => {
    expect(
      formatDateRange({ first: time("2020-07-01"), last: time("2020-07-01") }),
    ).toBe("1 Jul 2020");
  });
});

describe("notPlottedNote", () => {
  it("is empty when everything is plotted", () => {
    expect(
      notPlottedNote({ noValue: 0, unreadableTime: 0, duplicateTime: 0 }),
    ).toBeNull();
  });

  it("names each reason with the right number", () => {
    expect(
      notPlottedNote({ noValue: 4, unreadableTime: 1, duplicateTime: 0 }),
    ).toBe(
      "Not plotted: 4 rows with no value (shown as gaps) and 1 row with a date that couldn't be read.",
    );
    expect(
      notPlottedNote({ noValue: 1, unreadableTime: 0, duplicateTime: 2 }),
    ).toBe(
      "Not plotted: 1 row with no value (shown as a gap) and 2 rows that share a time with another row.",
    );
  });

  it("lists three reasons", () => {
    expect(
      notPlottedNote({ noValue: 1, unreadableTime: 1, duplicateTime: 2 }),
    ).toBe(
      "Not plotted: 1 row with no value (shown as a gap), 1 row with a date that couldn't be read and 2 rows that share a time with another row.",
    );
  });
});

describe("formatCell", () => {
  const column = (
    kind: "time" | "number" | "text",
    unit: "°C" | "K" | null = null,
  ) => ({ name: "c", label: "C", kind, unit });

  it("shows a temperature with one decimal place and no unit in the cell", () => {
    expect(formatCell(column("number", "°C"), 22.3018921360395)).toBe("22.3");
    expect(formatCell(column("number", "K"), 295.04)).toBe("295.0");
    expect(formatCell(column("number", "°C"), -0.04)).toBe("0.0");
  });

  it("groups whole numbers by thousands with a narrow space", () => {
    expect(formatCell(column("number"), 643452)).toBe("643 452");
    expect(formatCell(column("number"), -1234567)).toBe("-1 234 567");
    expect(formatCell(column("number"), 999)).toBe("999");
  });

  it("keeps other decimals as returned", () => {
    expect(formatCell(column("number"), 0.123456)).toBe("0.123456");
  });

  it("reads numbers written as text in a number column", () => {
    expect(formatCell(column("number", "°C"), "22.30189")).toBe("22.3");
  });

  it("shows readable times in UTC and anything else as returned", () => {
    expect(formatCell(column("time"), "2020-07-01")).toBe("1 Jul 2020");
    expect(formatCell(column("time"), "07/16/2020")).toBe("07/16/2020");
  });

  it("shows text as returned and missing values as empty", () => {
    expect(formatCell(column("text"), "Athens")).toBe("Athens");
    expect(formatCell(column("text"), { a: 1 })).toBe('{"a":1}');
    expect(formatCell(column("number"), null)).toBe("");
    expect(formatCell(column("number"), undefined)).toBe("");
  });
});

describe("formatValue", () => {
  it("adds the unit after the number", () => {
    expect(
      formatValue({ name: "c", label: "C", kind: "number", unit: "°C" }, 22.25),
    ).toBe("22.3 °C");
    expect(
      formatValue({ name: "c", label: "C", kind: "number", unit: null }, 4),
    ).toBe("4");
  });
});
