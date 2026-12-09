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

  it("clears every conversation's entry and every handed-over list, nothing else", () => {
    storeConversationSelection(CONV, ME, [A]);
    storeConversationSelection(OTHER, ME, [B]);
    sessionStorage.setItem("lastConversationId", CONV);
    sessionStorage.setItem("dg.chatSelection.ref", "{}");

    clearConversationSelections();

    expect(readConversationSelection(CONV, ME)).toBeNull();
    expect(readConversationSelection(OTHER, ME)).toBeNull();
    expect(sessionStorage.getItem("lastConversationId")).toBe(CONV);
    expect(sessionStorage.getItem("dg.chatSelection.ref")).toBeNull();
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

const C = "c1b9e4a7-5d23-4f80-8e6a-9f0d3b7c1e52";

/** The conversation's ETag and links, each link `[linkId, datasetId]`. */
const saved = (eTag: string, ...links: [string, string][]) => ({
  eTag,
  links: links.map(([id, datasetId]) => ({ id, eTag: `e-${id}`, datasetId })),
});

const gateway = (...reads: ReturnType<typeof saved>[]) => {
  const getConversationDatasetLinks = vi.fn();
  for (const read of reads)
    getConversationDatasetLinks.mockResolvedValueOnce(read);
  return {
    getConversationDatasetLinks,
    patchConversationDatasets: vi.fn().mockResolvedValue(undefined),
  };
};

describe("saveConversationSelection", () => {
  it("keeps saved links with their id and ETag, adds new ones and leaves removed ones out", async () => {
    const api = gateway(saved("tag-1", ["link-a", A], ["link-c", C]));

    await expect(saveConversationSelection(api, CONV, [A, B])).resolves.toBe(
      true,
    );

    expect(api.getConversationDatasetLinks).toHaveBeenCalledExactlyOnceWith(
      CONV,
    );
    expect(api.patchConversationDatasets).toHaveBeenCalledExactlyOnceWith(
      CONV,
      [
        { id: "link-a", datasetId: A, eTag: "e-link-a" },
        { id: null, datasetId: B },
      ],
      "tag-1",
    );
  });

  it("keeps the link of a dataset removed and added back", async () => {
    const api = gateway(saved("tag-1", ["link-a", A], ["link-b", B]));

    // A removed, C added, A added back.
    await saveConversationSelection(api, CONV, [B, C, A]);

    expect(api.patchConversationDatasets).toHaveBeenCalledOnce();
    expect(api.patchConversationDatasets.mock.calls[0][1]).toEqual([
      { id: "link-b", datasetId: B, eTag: "e-link-b" },
      { id: null, datasetId: C },
      { id: "link-a", datasetId: A, eTag: "e-link-a" },
    ]);
  });

  it("saves an emptied selection as an empty list", async () => {
    const api = gateway(saved("tag-1", ["link-a", A]));

    await saveConversationSelection(api, CONV, []);

    expect(api.patchConversationDatasets).toHaveBeenCalledWith(
      CONV,
      [],
      "tag-1",
    );
  });

  it.each([
    [
      "the same datasets in another order",
      [B, A],
      [
        ["link-a", A],
        ["link-b", B],
      ],
    ],
    ["nothing saved and nothing selected", [], []],
  ] as [string, string[], [string, string][]][])(
    "sends nothing when the selection equals the saved set (%s)",
    async (_name, selection, links) => {
      const api = gateway(saved("tag-1", ...links));

      await expect(
        saveConversationSelection(api, CONV, selection),
      ).resolves.toBe(true);

      expect(api.patchConversationDatasets).not.toHaveBeenCalled();
    },
  );

  it("after a rename between the read and the save, reads again and retries once", async () => {
    const api = gateway(
      saved("tag-1", ["link-a", A]),
      saved("tag-renamed", ["link-a", A]),
    );
    api.patchConversationDatasets.mockRejectedValueOnce(conflict());

    await expect(saveConversationSelection(api, CONV, [A, B])).resolves.toBe(
      true,
    );

    expect(api.getConversationDatasetLinks).toHaveBeenCalledTimes(2);
    expect(api.patchConversationDatasets).toHaveBeenNthCalledWith(
      2,
      CONV,
      [
        { id: "link-a", datasetId: A, eTag: "e-link-a" },
        { id: null, datasetId: B },
      ],
      "tag-renamed",
    );
  });

  it("gives up after a second conflict, without throwing", async () => {
    const api = gateway(saved("tag-1"), saved("tag-2"));
    api.patchConversationDatasets.mockRejectedValue(conflict());

    await expect(saveConversationSelection(api, CONV, [A])).resolves.toBe(
      false,
    );

    expect(api.patchConversationDatasets).toHaveBeenCalledTimes(2);
  });

  it("does not retry other failures", async () => {
    const api = gateway(saved("tag-1"));
    api.patchConversationDatasets.mockRejectedValue(gatewayError(500, null));

    await expect(saveConversationSelection(api, CONV, [A])).resolves.toBe(
      false,
    );

    expect(api.patchConversationDatasets).toHaveBeenCalledOnce();
  });

  it("saves nothing when the conversation can't be read", async () => {
    const api = gateway();
    api.getConversationDatasetLinks.mockRejectedValue(new Error("502"));

    await expect(saveConversationSelection(api, CONV, [A])).resolves.toBe(
      false,
    );

    expect(api.patchConversationDatasets).not.toHaveBeenCalled();
  });

  it("logs a failure without dataset or conversation IDs", async () => {
    const warn = vi.spyOn(logger, "logWarn").mockImplementation(() => {});
    const api = gateway(saved("tag-1"));
    api.patchConversationDatasets.mockRejectedValue(gatewayError(500, null));

    await saveConversationSelection(api, CONV, [A, B]);

    expect(warn).toHaveBeenCalledOnce();
    const logged = JSON.stringify(warn.mock.calls[0]);
    for (const id of [CONV, A, B]) expect(logged).not.toContain(id);
  });
});
