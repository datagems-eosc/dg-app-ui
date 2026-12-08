import { describe, expect, it } from "vitest";
import { revealDelta } from "./scrollReveal";

const band = { top: 136, bottom: 800 };

describe("revealDelta", () => {
  it("leaves a target that is already in view alone", () => {
    expect(
      revealDelta({ band, target: { top: 500, bottom: 600 }, anchorTop: 440 }),
    ).toBeNull();
  });

  it("brings a target below the fold up, with the anchor above it at the top", () => {
    expect(
      revealDelta({
        band,
        target: { top: 1300, bottom: 1400 },
        anchorTop: 1240,
      }),
    ).toBe(1240 - 136 - 16);
  });

  it("lands the same way when only the end of the target is hidden", () => {
    expect(
      revealDelta({ band, target: { top: 760, bottom: 860 }, anchorTop: 700 }),
    ).toBe(700 - 136 - 16);
  });

  it("keeps the target in view when the band is too short for the anchor too", () => {
    const short = { top: 56, bottom: 300 };
    expect(
      revealDelta({
        band: short,
        target: { top: 900, bottom: 1100 },
        anchorTop: 600,
      }),
    ).toBe(1100 - 300 + 16);
  });

  it("shows the top of a target taller than the band", () => {
    expect(
      revealDelta({
        band,
        target: { top: 1000, bottom: 2400 },
        anchorTop: 940,
      }),
    ).toBe(1000 - 136 - 16);
  });

  it("scrolls back up to a target hidden under the top edge", () => {
    expect(
      revealDelta({ band, target: { top: 60, bottom: 160 }, anchorTop: 0 }),
    ).toBe(0 - 136 - 16);
  });
});
