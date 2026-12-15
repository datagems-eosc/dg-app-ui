import { describe, expect, it } from "vitest";
import { middleEllipsis } from "./utils";

describe("middleEllipsis", () => {
  it("keeps a name that fits", () => {
    expect(middleEllipsis("meteo_tmin")).toBe("meteo_tmin");
    expect(middleEllipsis("a".repeat(40))).toBe("a".repeat(40));
  });

  it("cuts a long name in the middle, keeping its start and end", () => {
    const name =
      "udemy_output_All_Finance__Accounting_p1_p626.993ee366a6c845e28ca4635e8b264f0b.csv";
    const cut = middleEllipsis(name);
    expect(cut).toHaveLength(40);
    expect(cut.startsWith("udemy_output_All_Finance")).toBe(true);
    expect(cut.endsWith("f0b.csv")).toBe(true);
    expect(middleEllipsis("a".repeat(41))).toHaveLength(40);
  });

  it("still returns the requested length for a very small limit", () => {
    expect(middleEllipsis("abcdefgh", 4)).toBe("ab…h");
  });
});
