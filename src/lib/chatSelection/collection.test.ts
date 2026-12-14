import { describe, expect, it, vi } from "vitest";
import { collectionSelection } from "./collection";

const searchable = (id: string, name: string) => ({
  id,
  name,
  permissions: ["searchdataset"],
});

describe("collectionSelection", () => {
  it("checks the datasets a collection lists and keeps the searchable ones, named by the Gateway", async () => {
    const api = {
      queryDatasets: vi.fn().mockResolvedValue({
        items: [searchable("b", "Rainfall"), { id: "a", name: "Era5land" }],
      }),
    };

    const resolved = await collectionSelection(api, {
      id: "col-1",
      name: "Meteo",
      datasets: [
        { id: "a", code: "era5", name: "Old name" },
        { id: "b", code: "rain", name: "Old rain" },
        { id: "c", code: "gone", name: "Gone" },
      ],
    });

    expect(api.queryDatasets).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        ids: ["a", "b", "c"],
        project: { fields: ["id", "name", "permissions.searchDataset"] },
      }),
    );
    expect(resolved).toEqual({
      ids: ["b"],
      names: { b: "Rainfall" },
      dropped: 2,
    });
  });

  it("uses a user collection's datasetIds", async () => {
    const api = {
      queryDatasets: vi
        .fn()
        .mockResolvedValue({ items: [searchable("x", "Soil")] }),
    };

    await expect(
      collectionSelection(api, {
        id: "col-2",
        name: "Mine",
        datasetIds: ["x"],
      }),
    ).resolves.toMatchObject({ ids: ["x"], dropped: 0 });
  });

  it("pages through every dataset of a collection that lists none, past 100", async () => {
    const page = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) =>
        searchable(`d${from + i}`, `Dataset ${from + i}`),
      );
    const api = {
      queryDatasets: vi
        .fn()
        .mockResolvedValueOnce({ items: page(0, 100) })
        .mockResolvedValueOnce({ items: page(100, 30) }),
    };

    const resolved = await collectionSelection(api, {
      id: "col-3",
      name: "Big",
    });

    expect(resolved.ids).toHaveLength(130);
    expect(resolved.names.d129).toBe("Dataset 129");
    expect(api.queryDatasets).toHaveBeenCalledTimes(2);
    expect(api.queryDatasets.mock.calls[0][0]).toMatchObject({
      collectionIds: ["col-3"],
      page: { Offset: 0, Size: 100 },
      project: { fields: ["id", "name", "permissions.searchDataset"] },
    });
    expect(api.queryDatasets.mock.calls[1][0]).toMatchObject({
      page: { Offset: 100, Size: 100 },
    });
  });

  it("stops paging when the Gateway repeats a page", async () => {
    const full = Array.from({ length: 100 }, (_, i) =>
      searchable(`d${i}`, `Dataset ${i}`),
    );
    const api = { queryDatasets: vi.fn().mockResolvedValue({ items: full }) };

    const resolved = await collectionSelection(api, { id: "col-4", name: "X" });

    expect(resolved.ids).toHaveLength(100);
    expect(api.queryDatasets).toHaveBeenCalledTimes(2);
  });

  it("keeps listed datasets without own grant when the user may search globally", async () => {
    const api = {
      queryDatasets: vi
        .fn()
        .mockResolvedValue({ items: [{ id: "a", name: "Era5land" }] }),
    };

    await expect(
      collectionSelection(api, { id: "c", name: "M", datasetIds: ["a"] }, [
        "SearchDataset",
      ]),
    ).resolves.toEqual({ ids: ["a"], names: { a: "Era5land" }, dropped: 0 });
  });

  it("fails when the lookup fails", async () => {
    const api = { queryDatasets: vi.fn().mockRejectedValue(new Error("502")) };

    await expect(
      collectionSelection(api, { id: "c", name: "M", datasetIds: ["a"] }),
    ).rejects.toThrow("502");
  });
});
