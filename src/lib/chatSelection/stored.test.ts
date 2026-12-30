import { describe, expect, it, vi } from "vitest";
import { keepSearchableStoredResults, reopenedSelection } from "./stored";

const A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";
const B = "b7c1e4a2-9d38-4f60-8c25-1a7e3b9d05f4";
const C = "c1b9e4a7-5d23-4f80-8e6a-9f0d3b7c1e52";
const D = "d4e5f6a7-1b2c-4d3e-8f90-a1b2c3d4e5f6";

const results = (...payload: unknown[]) => [{ data: { payload } }];
const stored = (id: string) => ({ dataset: { id } });

const at = (second: number) =>
  new Date(Date.UTC(2026, 10, 20, 10, 0, second)).toISOString();

const gatewayWith = (...items: unknown[]) => ({
  queryDatasets: vi.fn().mockResolvedValue({ items }),
});

const searchable = (...ids: string[]) =>
  ids.map((id) => ({ id, permissions: ["searchdataset"] }));

const sources = (
  over: Partial<Parameters<typeof reopenedSelection>[1]> = {},
): Parameters<typeof reopenedSelection>[1] => ({
  tab: null,
  saved: [],
  messages: [],
  ...over,
});

describe("reopenedSelection", () => {
  it("selects this tab's selection first, over the saved datasets and the proposals", async () => {
    const api = gatewayWith(...searchable(A, B, C));

    await expect(
      reopenedSelection(
        api,
        sources({ tab: [C], saved: [A], messages: results(stored(B)) }),
      ),
    ).resolves.toEqual({ ids: [C], dropped: 0, searchable: [C, A, B] });
  });

  it("counts an empty tab selection as the user's choice", async () => {
    const api = gatewayWith(...searchable(A, B));

    await expect(
      reopenedSelection(
        api,
        sources({ tab: [], saved: [A], messages: results(stored(B)) }),
      ),
    ).resolves.toEqual({ ids: [], dropped: 0, searchable: [A, B] });
  });

  it("selects the saved datasets without tab state, not every proposed dataset", async () => {
    const api = gatewayWith(...searchable(A, B));

    await expect(
      reopenedSelection(
        api,
        sources({ saved: [A], messages: results(stored(A), stored(B)) }),
      ),
    ).resolves.toEqual({ ids: [A], dropped: 0, searchable: [A, B] });
  });

  it("selects only the latest proposal's datasets when there is nothing else, whatever the message order", async () => {
    const api = gatewayWith(...searchable(A, B, C));

    await expect(
      reopenedSelection(
        api,
        sources({
          messages: [
            { ...results(stored(B), stored(C))[0], createdAt: at(3) },
            { ...results(stored(A))[0], createdAt: at(1) },
            { ...results()[0], createdAt: at(5) },
          ],
        }),
      ),
    ).resolves.toEqual({ ids: [B, C], dropped: 0, searchable: [B, C, A] });
  });

  it("selects nothing and sends no lookup without any source", async () => {
    const api = gatewayWith();

    await expect(reopenedSelection(api, sources())).resolves.toEqual({
      ids: [],
      dropped: 0,
      searchable: [],
    });
    expect(api.queryDatasets).not.toHaveBeenCalled();
  });

  it("checks every source in one lookup of each dataset once", async () => {
    const api = gatewayWith();

    await reopenedSelection(
      api,
      sources({
        tab: [A],
        saved: [A, B],
        messages: [...results(stored(B), stored(C)), ...results(stored(D))],
      }),
    );

    expect(api.queryDatasets).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        ids: [A, B, C, D],
        project: { fields: ["id", "name", "permissions.searchDataset"] },
      }),
    );
  });

  it.each([
    ["tab", { tab: [A, B, C] }],
    ["saved", { saved: [A, B, C] }],
    ["proposal", { messages: results(stored(A), stored(B), stored(C)) }],
  ])(
    "drops and counts missing and unsearchable datasets from the %s source",
    async (_name, over) => {
      const api = gatewayWith(
        { id: A, permissions: ["searchdataset"] },
        { id: B, permissions: ["browsedataset"] },
      );

      await expect(reopenedSelection(api, sources(over))).resolves.toEqual({
        ids: [A],
        dropped: 2,
        searchable: [A],
      });
    },
  );

  it("keeps datasets without own grant when the user may search globally", async () => {
    const api = gatewayWith({ id: A }, { id: B, permissions: [] });

    await expect(
      reopenedSelection(api, sources({ saved: [A, B, C] }), ["SearchDataset"]),
    ).resolves.toEqual({ ids: [A, B], dropped: 1, searchable: [A, B] });
  });

  it.each([
    ["tab", { tab: [A] }],
    ["saved", { saved: [A] }],
    ["proposal", { messages: results(stored(A)) }],
  ])(
    "fails when the lookup fails, so nothing counts as checked (%s source)",
    async (_name, over) => {
      const api = {
        queryDatasets: vi.fn().mockRejectedValue(new Error("502")),
      };

      await expect(reopenedSelection(api, sources(over))).rejects.toThrow(
        "502",
      );
    },
  );

  it("ignores messages and items without a stored dataset", async () => {
    const api = gatewayWith();

    await reopenedSelection(
      api,
      sources({
        messages: [
          { data: { payload: { query: "q" } } },
          { data: undefined },
          ...results(null, "x", { dataset: {} }, { dataset: { id: "" } }),
        ],
      }),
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
