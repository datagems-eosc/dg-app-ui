import { describe, expect, it } from "vitest";
import { ApiErrorMessage, uiMessageOr } from "./apiErrors";

const FALLBACK = "Failed to load groups";

describe("uiMessageOr", () => {
  it("keeps a message the UI wrote", () => {
    expect(
      uiMessageOr(new Error(ApiErrorMessage.NO_AUTH_TOKEN), FALLBACK),
    ).toBe(ApiErrorMessage.NO_AUTH_TOKEN);
  });

  it.each([
    ["a parser error", new SyntaxError("Unexpected token '<'")],
    ["a runtime error", new TypeError("Cannot read properties of undefined")],
    ["a thrown string", ApiErrorMessage.NO_AUTH_TOKEN],
    ["null", null],
    ["undefined", undefined],
  ])("gives the fallback for %s", (_, err) => {
    expect(uiMessageOr(err, FALLBACK)).toBe(FALLBACK);
  });
});
