import { describe, expect, it, vi } from "vitest";
import { reopenedSelectionIds } from "./stored";

const A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";
const B = "b7c1e4a2-9d38-4f60-8c25-1a7e3b9d05f4";
const C = "c1b9e4a7-5d23-4f80-8e6a-9f0d3b7c1e52";
const D = "d4e5f6a7-1b2c-4d3e-8f90-a1b2c3d4e5f6";

const results = (...payload: unknown[]) => [{ data: { payload } }];
const stored = (id: string) => ({ dataset: { id } });

const gatewayWith = (...items: unknown[]) => ({
  queryDatasets: vi.fn().mockResolvedValue({ items }),
});

describe("reopenedSelectionIds", () => {
  it("keeps the conversation's own datasets and sends no lookup without stored results", async () => {
    const api = gatewayWith();

    await expect(reopenedSelectionIds(api, [A], [])).resolves.toEqual([A]);
    expect(api.queryDatasets).not.toHaveBeenCalled();
  });

  it("looks up each stored result not already selected, once", async () => {
    const api = gatewayWith();

    await reopenedSelectionIds(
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
      reopenedSelectionIds(api, [A], results(stored(B), stored(C))),
    ).resolves.toEqual([A, B, C]);
  });

  it("leaves out stored results the Gateway returns without the search grant or not at all", async () => {
    const api = gatewayWith(
      { id: B, permissions: ["browsedataset"] },
      // No dataset grants: the Gateway leaves the key out.
      { id: C },
    );

    await expect(
      reopenedSelectionIds(api, [], results(stored(B), stored(C), stored(D))),
    ).resolves.toEqual([]);
  });

  it("adds stored results without own grant when the user may search globally", async () => {
    const api = gatewayWith({ id: B }, { id: C, permissions: [] });

    await expect(
      reopenedSelectionIds(api, [A], results(stored(B), stored(C), stored(D)), [
        "SearchDataset",
      ]),
    ).resolves.toEqual([A, B, C]);
  });

  it("keeps only the conversation's own datasets when the lookup fails", async () => {
    const api = { queryDatasets: vi.fn().mockRejectedValue(new Error("502")) };

    await expect(
      reopenedSelectionIds(api, [A], results(stored(B))),
    ).resolves.toEqual([A]);
  });

  it("ignores messages and items without a stored dataset", async () => {
    const api = gatewayWith();

    await reopenedSelectionIds(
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
