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

  it("skips blank lines, such as a doubled trailing line break", () => {
    expect(parseCsv("a,b\n\n")).toEqual({ columns: ["a", "b"], rows: [] });
    expect(parseCsv("a,b\n1,2\n\n3,4\n")).toEqual({
      columns: ["a", "b"],
      rows: [
        ["1", "2"],
        ["3", "4"],
      ],
    });
  });

  it("returns no columns for empty text", () => {
    expect(parseCsv("")).toEqual({ columns: [], rows: [] });
  });

  it("preserves empty quoted rows, including at EOF, around a blank line", () => {
    expect(parseCsv('note\r\n""\r\n\r\n""')).toEqual({
      columns: ["note"],
      rows: [[""], [""]],
    });
  });
});
