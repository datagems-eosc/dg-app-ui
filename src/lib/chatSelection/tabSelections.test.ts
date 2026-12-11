import { afterEach, describe, expect, it, vi } from "vitest";
import {
  readConversationSelection,
  storeConversationSelection,
} from "./conversationSelection";
import { loadGlobalPermissions } from "./globalPermissions";
import { chatUrlForDatasets, readChatSelection } from "./handover";
import { clearTabSelections } from "./tabSelections";

const A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";
const CONV = "c0ffee00-0000-4000-8000-000000000001";
const ME = "user-1";
const longList = Array.from(
  { length: 60 },
  (_, i) => `00000000-0000-4000-8000-${i.toString(16).padStart(12, "0")}`,
);
const queryOf = (url: string) =>
  new URLSearchParams(url.slice(url.indexOf("?") + 1));

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("clearTabSelections", () => {
  it("clears every conversation's selection and every handed-over list, nothing else", () => {
    storeConversationSelection(CONV, ME, [A]);
    const url = chatUrlForDatasets(longList, ME);
    sessionStorage.setItem("lastConversationId", CONV);

    clearTabSelections();

    expect(readConversationSelection(CONV, ME)).toBeNull();
    expect(readChatSelection(queryOf(url), ME)).toEqual([]);
    expect(sessionStorage.length).toBe(1);
    expect(sessionStorage.getItem("lastConversationId")).toBe(CONV);
  });

  it("forgets the global permissions read for the signed-out user", async () => {
    const source = {
      getPrincipalPermissions: vi.fn(async () => ["SearchDataset"]),
    };
    await loadGlobalPermissions(source, ME);

    clearTabSelections();
    await loadGlobalPermissions(source, ME);

    expect(source.getPrincipalPermissions).toHaveBeenCalledTimes(2);
  });

  it("never throws when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "key").mockImplementation(() => {
      throw new Error("blocked");
    });

    expect(() => clearTabSelections()).not.toThrow();
  });
});
