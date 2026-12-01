import { describe, expect, it, vi } from "vitest";
import { MAX_DATASETS_PER_QUERY, queryDatasetsByIds } from "./datasetLookup";

const ids = (count: number) =>
  Array.from({ length: count }, (_, i) => `id-${i}`);

const echoApi = () => ({
  queryDatasets: vi.fn(async (payload: { ids: string[] }) => ({
    items: payload.ids.map((id) => ({ id })),
  })),
});

describe("queryDatasetsByIds", () => {
  it("asks for exactly the given datasets in one ordered page", async () => {
    const api = echoApi();

    await queryDatasetsByIds(api, ["a", "b"], ["id", "name"]);

    expect(api.queryDatasets).toHaveBeenCalledExactlyOnceWith({
      project: { fields: ["id", "name"] },
      ids: ["a", "b"],
      page: { Offset: 0, Size: 2 },
      // The Gateway refuses paging without ordering.
      Order: { Items: ["+code"] },
    });
  });

  it("splits a longer list into pages the Gateway accepts and merges the answers", async () => {
    const api = echoApi();
    const all = ids(MAX_DATASETS_PER_QUERY * 2 + 50);

    const items = await queryDatasetsByIds(api, all, ["id"]);

    expect(
      api.queryDatasets.mock.calls.map(([payload]) => payload.ids.length),
    ).toEqual([MAX_DATASETS_PER_QUERY, MAX_DATASETS_PER_QUERY, 50]);
    expect(items.map((item) => (item as { id: string }).id)).toEqual(all);
  });

  it("adds extra request options to every page", async () => {
    const api = echoApi();

    await queryDatasetsByIds(api, ["a"], ["id"], {
      Metadata: { CountAll: true },
    });

    expect(api.queryDatasets.mock.calls[0][0]).toMatchObject({
      Metadata: { CountAll: true },
    });
  });

  it("fails when any page fails", async () => {
    const api = {
      queryDatasets: vi
        .fn()
        .mockResolvedValueOnce({ items: [] })
        .mockRejectedValueOnce(new Error("400")),
    };

    await expect(
      queryDatasetsByIds(api, ids(MAX_DATASETS_PER_QUERY + 1), ["id"]),
    ).rejects.toThrow("400");
  });
});
