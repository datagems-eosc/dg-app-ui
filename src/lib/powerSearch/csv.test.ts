import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";

describe("parseCsv", () => {
  it("reads a header and rows, including quoted commas, quotes and line breaks", () => {
    const csv =
      'date,station,"note"\r\n1991-01-01,"Verona, IT","said ""hi"""\n1991-01-02,Padova,"two\nlines"\n';
    expect(parseCsv(csv)).toEqual({
      columns: ["date", "station", "note"],
      rows: [
        ["1991-01-01", "Verona, IT", 'said "hi"'],
        ["1991-01-02", "Padova", "two\nlines"],
      ],
    });
  });

  it("returns a header with no rows for an empty result", () => {
    expect(parseCsv("a,b\n")).toEqual({ columns: ["a", "b"], rows: [] });
  });

  it("returns no columns for empty text", () => {
    expect(parseCsv("")).toEqual({ columns: [], rows: [] });
  });

  it("preserves an empty single-column row and a quoted empty value at EOF", () => {
    expect(parseCsv('name\r\nAthens\r\n\r\nPatras\r\n""')).toEqual({
      columns: ["name"],
      rows: [["Athens"], [""], ["Patras"], [""]],
    });
  });
});
