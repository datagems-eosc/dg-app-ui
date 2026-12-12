import { describe, expect, it } from "vitest";
import { assignColors, SERIES_COLORS } from "./seriesColors";

describe("assignColors", () => {
  it("keeps a column's colour when others change", () => {
    const first = assignColors(["a", "b"], {});
    const next = assignColors(["b", "c"], first);
    expect(next.b).toBe(first.b);
    expect(next.c).toBe(SERIES_COLORS[0]);
  });

  it("gives a column named constructor a palette colour", () => {
    expect(assignColors(["constructor"], {}).constructor).toBe(
      SERIES_COLORS[0],
    );
  });
});
