import { describe, expect, it } from "vitest";
import type { TableData } from "@/types/chat";
import {
  athensMinMaxTable,
  athensTimeTable,
  zurichSingleTable,
} from "./fixtures/observed";
import {
  MISSING,
  missingValuesTable,
  reorderedCellsTable,
  table,
} from "./fixtures/synthetic";
import { interpretAnswerData } from "./interpret";

const day = (n: number) => `2020-07-${String(n).padStart(2, "0")}`;

describe("interpretAnswerData", () => {
  it("reads the real min and max answer as a series with two numeric columns", () => {
    const data = interpretAnswerData(athensMinMaxTable);
    expect(
      data?.columns.map(({ name, kind, unit }) => [name, kind, unit]),
    ).toEqual([
      ["date", "time", null],
      ["min_tmin_celsius", "number", "°C"],
      ["max_tmax_celsius", "number", "°C"],
    ]);
    expect(data?.timeColumn).toBe("date");
    expect(data?.numericColumns).toEqual([
      "min_tmin_celsius",
      "max_tmax_celsius",
    ]);
    expect(data?.points).toHaveLength(31);
    expect(data?.points[0].values.min_tmin_celsius).toBeCloseTo(22.3019, 3);
    expect(data?.canChart).toBe(true);
    expect(data?.dateRange?.first.raw).toBe("2020-07-01");
    expect(data?.dateRange?.last.raw).toBe("2020-07-31");
    expect(data?.single).toBeNull();
  });

  it("reads a timestamp column of the observed average answer", () => {
    const data = interpretAnswerData(athensTimeTable);
    expect(data?.timeColumn).toBe("time");
    expect(data?.numericColumns).toEqual(["avg_tmean_celsius"]);
    expect(data?.canChart).toBe(true);
  });

  it("recognises an ISO date column by its values when the name is not a time name", () => {
    const data = interpretAnswerData(
      table(
        ["measured_on", "rainfall"],
        [
          [day(1), 1.2],
          [day(2), 0],
        ],
      ),
    );
    expect(data?.timeColumn).toBe("measured_on");
    expect(data?.canChart).toBe(true);
  });

  it("keeps a time-named column with some unreadable values as the time column", () => {
    const data = interpretAnswerData(missingValuesTable);
    expect(data?.timeColumn).toBe("day");
    expect(data?.notPlotted.unreadableTime).toBe(1);
    expect(data?.points).toHaveLength(30);
  });

  it("does not chart without a date or time column", () => {
    const data = interpretAnswerData(
      table(
        ["city", "population", "lowest_temperature_celsius"],
        [
          ["Athens", 643452, 21.3],
          ["Patras", 215922, 20.6],
        ],
      ),
    );
    expect(data?.timeColumn).toBeNull();
    expect(data?.columns.map((c) => c.kind)).toEqual([
      "text",
      "number",
      "number",
    ]);
    expect(data?.canChart).toBe(false);
  });

  it("does not chart when two unnamed columns both hold dates", () => {
    const data = interpretAnswerData(
      table(
        ["start_on", "end_on", "value"],
        [
          [day(1), day(2), 1],
          [day(3), day(4), 2],
        ],
      ),
    );
    expect(data?.timeColumn).toBeNull();
    expect(data?.canChart).toBe(false);
  });

  it("prefers the time-named column when two columns hold dates", () => {
    const data = interpretAnswerData(
      table(
        ["date", "loaded_on", "value"],
        [
          [day(1), day(9), 1],
          [day(2), day(9), 2],
        ],
      ),
    );
    expect(data?.timeColumn).toBe("date");
  });

  it("does not chart a single readable time", () => {
    const data = interpretAnswerData(table(["day", "value"], [[day(1), 3]]));
    expect(data?.canChart).toBe(false);
  });

  it("treats a column with any text as text", () => {
    const data = interpretAnswerData(
      table(
        ["date", "station", "value"],
        [
          [day(1), "A", 1],
          [day(2), 12, 2],
        ],
      ),
    );
    expect(data?.numericColumns).toEqual(["value"]);
    expect(data?.columns[1].kind).toBe("text");
  });

  it("keeps a column with only missing values out of the chart", () => {
    const data = interpretAnswerData(
      table(
        ["date", "empty", "value"],
        [
          [day(1), null, 1],
          [day(2), MISSING, 2],
        ],
      ),
    );
    expect(data?.numericColumns).toEqual(["value"]);
  });

  it("reads numbers written as text only when asked, for CSV previews", () => {
    const csvLike = table(
      ["date", "value"],
      [
        [day(1), "22.5"],
        [day(2), "-3e2"],
      ],
    );
    expect(interpretAnswerData(csvLike)?.numericColumns).toEqual([]);
    const data = interpretAnswerData(csvLike, { numericStrings: true });
    expect(data?.numericColumns).toEqual(["value"]);
    expect(data?.points[1].values.value).toBe(-300);
  });

  it("sorts points by time and binds cells by column name", () => {
    const data = interpretAnswerData(reorderedCellsTable);
    expect(data?.points.map((p) => p.time.raw)).toEqual([day(1), day(2)]);
    expect(data?.points[0].values.avg_tmean_celsius).toBe(29.9);
  });

  it("marks rows sharing a time as not plotted", () => {
    const data = interpretAnswerData(
      table(
        ["date", "value"],
        [
          [day(1), 1],
          [day(1), 2],
          [day(2), 3],
          [day(3), 4],
        ],
      ),
    );
    expect(data?.notPlotted.duplicateTime).toBe(2);
    expect(data?.points).toHaveLength(2);
  });

  it("offers a single value for one row with one column", () => {
    const data = interpretAnswerData(zurichSingleTable);
    expect(data?.single?.column.name).toBe("avg_tmean_celsius");
    expect(data?.single?.value).toBeCloseTo(22.248, 2);
  });

  it("returns null for a missing or malformed table", () => {
    expect(interpretAnswerData(undefined)).toBeNull();
    expect(
      interpretAnswerData({ columns: [], rows: [] } as unknown as TableData),
    ).toBeNull();
    expect(
      interpretAnswerData({
        columns: [null],
        rows: [],
      } as unknown as TableData),
    ).toBeNull();
  });

  it("keeps an answer with columns and no rows, with nothing to chart", () => {
    const data = interpretAnswerData(table(["date", "value"], []));
    expect(data?.rows).toEqual([]);
    expect(data?.canChart).toBe(false);
  });
});

describe("text that only looks like a number", () => {
  it("keeps codes with leading zeros and long digit strings as text", () => {
    const data = interpretAnswerData(
      table(
        ["date", "station_code", "id", "value"],
        [
          ["2020-07-01", "00123", "12345678901234567890", "1.5"],
          ["2020-07-02", "00456", "12345678901234567891", "2"],
        ],
      ),
      { numericStrings: true },
    );
    expect(data?.columns.map((c) => c.kind)).toEqual([
      "time",
      "text",
      "text",
      "number",
    ]);
  });
});
