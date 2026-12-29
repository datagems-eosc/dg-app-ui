import { describe, expect, it } from "vitest";
import { formatFileSize } from "./utils";

describe("formatFileSize", () => {
  it.each([
    undefined,
    null,
    "",
    "unknown",
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ])("says N/A for %s", (size) => {
    expect(formatFileSize(size)).toBe("N/A");
  });

  it.each([
    [0, "0.0 B"],
    [1536, "1.5 KB"],
    ["1048576", "1.0 MB"],
  ])("formats %s", (size, text) => {
    expect(formatFileSize(size)).toBe(text);
  });
});
