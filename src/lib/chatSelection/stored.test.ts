import { describe, expect, it, vi } from "vitest";
import { keepSearchableStoredResults, reopenedSelection } from "./stored";

const A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";
const B = "b7c1e4a2-9d38-4f60-8c25-1a7e3b9d05f4";
const C = "c1b9e4a7-5d23-4f80-8e6a-9f0d3b7c1e52";
const D = "d4e5f6a7-1b2c-4d3e-8f90-a1b2c3d4e5f6";

const results = (...payload: unknown[]) => [{ data: { payload } }];
const stored = (id: string) => ({ dataset: { id } });

const gatewayWith = (...items: unknown[]) => ({
  queryDatasets: vi.fn().mockResolvedValue({ items }),
});

describe("reopenedSelection", () => {
  it("keeps the conversation's own datasets and sends no lookup without stored results", async () => {
    const api = gatewayWith();

    await expect(reopenedSelection(api, [A], [])).resolves.toEqual({
      ids: [A],
      dropped: 0,
    });
    expect(api.queryDatasets).not.toHaveBeenCalled();
  });

  it("looks up each stored result not already selected, once", async () => {
    const api = gatewayWith();

    await reopenedSelection(
      api,
      [A],
      [...results(stored(A), stored(B)), ...results(stored(B), stored(C))],
    );

    expect(api.queryDatasets).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        ids: [B, C],
        project: { fields: ["id", "name", "permissions.searchDataset"] },
      }),
    );
  });

  it("adds the stored results the user may search after the conversation's own datasets", async () => {
    const api = gatewayWith(
      { id: C, permissions: ["searchdataset"] },
      { id: B, permissions: ["searchdataset"] },
    );

    await expect(
      reopenedSelection(api, [A], results(stored(B), stored(C))),
    ).resolves.toEqual({ ids: [A, B, C], dropped: 0 });
  });

  it("leaves out and counts stored results the Gateway returns without the search grant or not at all", async () => {
    const api = gatewayWith(
      { id: B, permissions: ["browsedataset"] },
      // No dataset grants: the Gateway leaves the key out.
      { id: C },
    );

    await expect(
      reopenedSelection(api, [], results(stored(B), stored(C), stored(D))),
    ).resolves.toEqual({ ids: [], dropped: 3 });
  });

  it("adds stored results without own grant when the user may search globally", async () => {
    const api = gatewayWith({ id: B }, { id: C, permissions: [] });

    await expect(
      reopenedSelection(api, [A], results(stored(B), stored(C), stored(D)), [
        "SearchDataset",
      ]),
    ).resolves.toEqual({ ids: [A, B, C], dropped: 1 });
  });

  it("keeps only the conversation's own datasets, counting nothing, when the lookup fails", async () => {
    const api = { queryDatasets: vi.fn().mockRejectedValue(new Error("502")) };

    await expect(
      reopenedSelection(api, [A], results(stored(B))),
    ).resolves.toEqual({ ids: [A], dropped: 0 });
  });

  it("ignores messages and items without a stored dataset", async () => {
    const api = gatewayWith();

    await reopenedSelection(
      api,
      [],
      [
        { data: { payload: { query: "q" } } },
        { data: undefined },
        ...results(null, "x", { dataset: {} }, { dataset: { id: "" } }),
      ],
    );

    expect(api.queryDatasets).not.toHaveBeenCalled();
  });
});

describe("keepSearchableStoredResults", () => {
  it("keeps only the stored results whose dataset may be searched, leaving other messages alone", () => {
    const question = { kind: 2, data: { payload: { question: "q" } } };
    const messages = [question, ...results(stored(A), stored(B), { note: 1 })];

    const kept = keepSearchableStoredResults(messages, new Set([A]));

    expect(kept[0]).toBe(question);
    expect(kept[1]).toEqual({ data: { payload: [stored(A), { note: 1 }] } });
  });

  it("changes nothing without a set", () => {
    const messages = results(stored(A));

    expect(keepSearchableStoredResults(messages, null)).toBe(messages);
  });
});
