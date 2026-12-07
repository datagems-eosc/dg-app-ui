import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubLayout } from "./__testing__/layout";
import { ShortenedName } from "./ShortenedName";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const name =
  "smoke-readings.d60ba85b23964e47a2d66ac0b09a5411.9fabdb30-ef40-4bb1-b47a-dc0f28798b80.csv";

describe("ShortenedName", () => {
  it("shows a name that fits as it is", () => {
    stubLayout({ width: 400 });
    render(<ShortenedName name="readings.csv" />);
    expect(screen.getByText("readings.csv")).toBeInTheDocument();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("shortens a long name in the middle, keeping its end and the whole name", async () => {
    vi.useFakeTimers();
    stubLayout({ width: 200 });
    const { container } = render(<ShortenedName name={name} />);
    const shown = container.querySelector("[data-shown]")?.textContent ?? "";
    expect(shown).toMatch(/^smoke-[^…]*…[^…]*\.csv$/);
    expect(shown.length * 8).toBeLessThanOrEqual(200);
    // Assistive technology reads the whole name, never the cut.
    expect(screen.getByText(name)).toHaveClass("sr-only");
    fireEvent.mouseEnter(
      container.querySelector("[data-shown]")?.parentElement as HTMLElement,
    );
    await act(() => vi.runAllTimersAsync());
    expect(screen.getAllByText(name)).toHaveLength(2);
  });

  it("shows a new name at once, never the previous one", () => {
    const { container, rerender } = render(<ShortenedName name="first.csv" />);
    rerender(<ShortenedName name="second.csv" />);
    expect(container).toHaveTextContent(/^second\.csv$/);
  });
  it("shortens again when the font grows at the same width, as a selected row turns medium weight", () => {
    // Reports only real size changes: an absolutely placed ruler is as wide
    // as its text, a block box as wide as its container.
    const watched: { node: HTMLElement; run: () => void; size: number }[] = [];
    const sizeOf = (node: HTMLElement) =>
      node.classList.contains("absolute") ? node.scrollWidth : node.clientWidth;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private run: () => void) {}
        observe(node: HTMLElement) {
          watched.push({ node, run: this.run, size: sizeOf(node) });
        }
        disconnect() {}
      },
    );
    const flush = () =>
      act(() => {
        for (const entry of watched) {
          const size = sizeOf(entry.node);
          if (size === entry.size) continue;
          entry.size = size;
          entry.run();
        }
      });
    const fits = "readings-2024-final.csv"; // 23 characters
    stubLayout({ width: 200, char: 8 });
    const { container } = render(<ShortenedName name={fits} />);
    flush();
    const shown = () =>
      container.querySelector("[data-shown]")?.textContent ?? "";
    expect(shown()).toBe(fits);

    // Same width, wider glyphs: 23 x 9.5 px no longer fits in 200 px.
    stubLayout({ width: 200, char: 9.5 });
    flush();
    expect(shown()).toContain("…");
    expect(shown().length * 9.5).toBeLessThanOrEqual(200);
    vi.unstubAllGlobals();
  });
});
