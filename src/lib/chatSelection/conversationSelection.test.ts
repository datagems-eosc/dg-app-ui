import { afterEach, describe, expect, it, vi } from "vitest";
import { GatewayError, GatewayErrorKind } from "@/lib/gatewayError";
import * as logger from "@/lib/logger";
import {
  clearConversationSelection,
  clearConversationSelections,
  readConversationSelection,
  saveConversationSelection,
  storeConversationSelection,
} from "./conversationSelection";

const A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";
const B = "b7c1e4a2-9d38-4f60-8c25-1a7e3b9d05f4";
const CONV = "c0ffee00-0000-4000-8000-000000000001";
const OTHER = "c0ffee00-0000-4000-8000-000000000002";
const ME = "user-1";

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("conversationSelection", () => {
  it("reads back what was stored for the conversation", () => {
    storeConversationSelection(CONV, ME, [A, B]);

    expect(readConversationSelection(CONV, ME)).toEqual([A, B]);
  });

  it("reads an empty stored selection as empty, not as missing", () => {
    storeConversationSelection(CONV, ME, []);

    expect(readConversationSelection(CONV, ME)).toEqual([]);
  });

  it("reads nothing for a conversation without an entry, even when another has one", () => {
    storeConversationSelection(OTHER, ME, [A]);

    expect(readConversationSelection(CONV, ME)).toBeNull();
  });

  it("ignores and removes another principal's entry", () => {
    storeConversationSelection(CONV, "user-2", [A]);

    expect(readConversationSelection(CONV, ME)).toBeNull();
    expect(readConversationSelection(CONV, "user-2")).toBeNull();
  });

  it("stores and reads nothing without a principal", () => {
    storeConversationSelection(CONV, null, [A]);
    expect(sessionStorage.length).toBe(0);

    storeConversationSelection(CONV, ME, [A]);
    expect(readConversationSelection(CONV, null)).toBeNull();
  });

  it.each([
    ["not JSON", "{"],
    [
      "another version",
      JSON.stringify({ version: 99, principalId: ME, ids: [A] }),
    ],
    ["ids not a list", JSON.stringify({ version: 1, principalId: ME, ids: A })],
    [
      "an ID that is not a GUID",
      JSON.stringify({ version: 1, principalId: ME, ids: [A, "x"] }),
    ],
    ["null", "null"],
  ])("ignores a broken entry (%s)", (_name, value) => {
    sessionStorage.setItem(`chatSelection:${CONV}`, value);

    expect(readConversationSelection(CONV, ME)).toBeNull();
  });

  it("stores each valid ID once", () => {
    storeConversationSelection(CONV, ME, [A, B, A, "x"]);

    expect(readConversationSelection(CONV, ME)).toEqual([A, B]);
  });

  it("clears one conversation's entry", () => {
    storeConversationSelection(CONV, ME, [A]);
    storeConversationSelection(OTHER, ME, [B]);

    clearConversationSelection(CONV);

    expect(readConversationSelection(CONV, ME)).toBeNull();
    expect(readConversationSelection(OTHER, ME)).toEqual([B]);
  });

  it("clears every conversation's entry and nothing else", () => {
    storeConversationSelection(CONV, ME, [A]);
    storeConversationSelection(OTHER, ME, [B]);
    sessionStorage.setItem("lastConversationId", CONV);
    sessionStorage.setItem("dg.chatSelection.ref", "{}");

    clearConversationSelections();

    expect(readConversationSelection(CONV, ME)).toBeNull();
    expect(readConversationSelection(OTHER, ME)).toBeNull();
    expect(sessionStorage.getItem("lastConversationId")).toBe(CONV);
    expect(sessionStorage.getItem("dg.chatSelection.ref")).toBe("{}");
  });

  it("never throws when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    expect(() => storeConversationSelection(CONV, ME, [A])).not.toThrow();
    expect(readConversationSelection(CONV, ME)).toBeNull();
    expect(() => clearConversationSelections()).not.toThrow();
  });
});

const gatewayError = (status: number, code: number | null) =>
  new GatewayError("failed", {
    kind: GatewayErrorKind.Generic,
    status,
    code,
    source: null,
    upstreamStatus: null,
    correlationId: null,
  });

const conflict = () => gatewayError(400, 107);

const gateway = () => ({
  getConversationETag: vi
    .fn()
    .mockResolvedValueOnce("tag-1")
    .mockResolvedValueOnce("tag-2"),
  patchConversationDatasets: vi.fn().mockResolvedValue(undefined),
});

describe("saveConversationSelection", () => {
  it("reads the ETag right before saving the whole selection", async () => {
    const api = gateway();

    await expect(saveConversationSelection(api, CONV, [A, B])).resolves.toBe(
      true,
    );

    expect(api.getConversationETag).toHaveBeenCalledExactlyOnceWith(CONV);
    expect(api.patchConversationDatasets).toHaveBeenCalledExactlyOnceWith(
      CONV,
      [A, B],
      "tag-1",
    );
  });

  it("saves an empty selection as an empty list", async () => {
    const api = gateway();

    await saveConversationSelection(api, CONV, []);

    expect(api.patchConversationDatasets).toHaveBeenCalledWith(
      CONV,
      [],
      "tag-1",
    );
  });

  it("reads the ETag again and retries once after a conflict", async () => {
    const api = gateway();
    api.patchConversationDatasets.mockRejectedValueOnce(conflict());

    await expect(saveConversationSelection(api, CONV, [A])).resolves.toBe(true);

    expect(api.patchConversationDatasets).toHaveBeenNthCalledWith(
      2,
      CONV,
      [A],
      "tag-2",
    );
  });

  it("gives up after a second conflict, without throwing", async () => {
    const api = gateway();
    api.patchConversationDatasets.mockRejectedValue(conflict());

    await expect(saveConversationSelection(api, CONV, [A])).resolves.toBe(
      false,
    );

    expect(api.patchConversationDatasets).toHaveBeenCalledTimes(2);
  });

  it("does not retry other failures", async () => {
    const api = gateway();
    api.patchConversationDatasets.mockRejectedValue(gatewayError(500, null));

    await expect(saveConversationSelection(api, CONV, [A])).resolves.toBe(
      false,
    );

    expect(api.patchConversationDatasets).toHaveBeenCalledOnce();
  });

  it("saves nothing when the ETag can't be read", async () => {
    const api = gateway();
    api.getConversationETag.mockReset().mockRejectedValue(new Error("502"));

    await expect(saveConversationSelection(api, CONV, [A])).resolves.toBe(
      false,
    );

    expect(api.patchConversationDatasets).not.toHaveBeenCalled();
  });

  it("logs a failure without dataset or conversation IDs", async () => {
    const warn = vi.spyOn(logger, "logWarn").mockImplementation(() => {});
    const api = gateway();
    api.patchConversationDatasets.mockRejectedValue(gatewayError(500, null));

    await saveConversationSelection(api, CONV, [A, B]);

    expect(warn).toHaveBeenCalledOnce();
    const logged = JSON.stringify(warn.mock.calls[0]);
    for (const id of [CONV, A, B]) expect(logged).not.toContain(id);
  });
});
