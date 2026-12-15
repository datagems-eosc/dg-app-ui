import { describe, expect, it } from "vitest";
import { monthTickStep, niceTicks } from "./AnswerChart";

describe("niceTicks", () => {
  it("brackets a flat line instead of looping forever", () => {
    expect(niceTicks(22, 22)).toEqual([21, 21.5, 22, 22.5, 23]);
    expect(niceTicks(0, 0)).toEqual([-1, -0.5, 0, 0.5, 1]);
    expect(niceTicks(1e6, 1e6).length).toBeLessThan(8);
    for (const value of [2e16, -1e20]) {
      const ticks = niceTicks(value, value);
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(ticks[0]).toBeLessThanOrEqual(value);
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(value);
    }
  });

  it("still gives two ticks when the span overflows", () => {
    expect(niceTicks(-1e308, 1e308)).toEqual([-1e308, 1e308]);
  });

  it("covers the range on a 1, 2 or 5 step", () => {
    expect(niceTicks(18.87, 37.33)).toEqual([15, 20, 25, 30, 35, 40]);
    expect(niceTicks(0.12, 0.48)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5]);
  });
});

describe("monthTickStep", () => {
  it("labels every month when there is room and thins them on long series", () => {
    expect(monthTickStep(12, 640)).toBe(1);
    expect(monthTickStep(60, 640)).toBeGreaterThanOrEqual(6);
    expect(monthTickStep(60, 300)).toBeGreaterThan(monthTickStep(60, 640));
  });
});
