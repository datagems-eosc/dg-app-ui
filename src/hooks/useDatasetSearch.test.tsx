import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDefaultFilters } from "@/config/filterOptions";
import { ApiErrorMessage } from "@/lib/apiErrors";
import {
  mapApiDatasetToDataset,
  mapDiscoveryResults,
} from "@/lib/datasetMapping";
import {
  gatewayErrorFromNetworkFailure,
  gatewayErrorFromResponse,
} from "@/lib/gatewayError";
import {
  CORRELATION_ID,
  commonErrorBody,
  GATEWAY_UPSTREAM_FAILED,
  serviceCause,
  upstreamFailureBody,
} from "@/lib/gatewayError.fixtures";
import { logError } from "@/lib/logger";
import { clearVocabularyCache } from "@/lib/vocabularyService";
import { type DatasetSearchScope, useDatasetSearch } from "./useDatasetSearch";

const api = {
  hasToken: true,
  queryDatasets: vi.fn(),
  queryUserCollections: vi.fn(),
  searchCrossDataset: vi.fn(),
  getFieldsOfScience: vi.fn(),
};

// useApi returns a new object on every render, as the real hook does.
vi.mock("@/hooks/useApi", () => ({ useApi: () => ({ ...api }) }));
vi.mock("@/lib/logger", () => ({ logError: vi.fn() }));

const ALL: DatasetSearchScope = { kind: "all" };

/**
 * The field paths (`collections.id`) a mapper reads from the given payloads,
 * fallbacks included when a payload leaves the main field out.
 */
function fieldsRead(map: (payload: unknown) => unknown, payloads: unknown[]) {
  const read = new Set<string>();
  const watch = (value: unknown, path: string): unknown => {
    if (typeof value !== "object" || value === null) return value;
    if (Array.isArray(value)) return value.map((item) => watch(item, path));
    const note = (key: string) => {
      const field = path ? `${path}.${key}` : key;
      read.add(field);
      return field;
    };
    return new Proxy(value as Record<string | symbol, unknown>, {
      get: (target, key) =>
        typeof key === "string" ? watch(target[key], note(key)) : target[key],
      has: (target, key) => {
        if (typeof key === "string") note(key);
        return key in target;
      },
    });
  };
  for (const payload of payloads) map(watch(payload, ""));
  // "collections" is only read on the way to "collections.id".
  const all = [...read];
  return all
    .filter((f) => !all.some((g) => g.startsWith(`${f}.`)))
    .map((f) =>
      f === "permissions" || f.endsWith(".permissions")
        ? `${f}.searchDataset`
        : f,
    )
    .sort();
}

const FULL_DATASET = {
  id: "d1",
  code: "d1-code",
  name: "Rain",
  description: "Daily rain",
  license: "MIT",
  mimeType: "text/csv",
  url: "https://example.org/rain.csv",
  fieldOfScience: ["1.5"],
  keywords: ["rain"],
  size: 10,
  datePublished: "2024-01-01",
  collections: [{ id: "c1", code: "meteo", name: "Meteo" }],
};
// Leaves the main fields out so that every fallback is read too.
const BARE_DATASET = { id: "d2" };

const catalogueCalls = () => api.queryDatasets.mock.calls.map(([p]) => p);
const lastCatalogue = () => catalogueCalls().at(-1);

const renderSearch = (scope: DatasetSearchScope | null = ALL) =>
  renderHook(({ scope }) => useDatasetSearch({ scope }), {
    initialProps: { scope },
  });

describe("useDatasetSearch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.hasToken = true;
    api.queryDatasets.mockResolvedValue({ items: [], count: 0 });
    api.searchCrossDataset.mockResolvedValue({ result: [] });
  });

  describe("name search", () => {
    it("sends the typed text unescaped", async () => {
      // The dataset `like` on dev does not honour backslash escapes: an
      // escaped "test_Best" finds nothing (known bug).
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));

      act(() => result.current.onSearchTermSubmit("air_quality"));

      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(2));
      expect(lastCatalogue().like).toBe("%air_quality%");
    });

    it("sends ordinary text as before", async () => {
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));

      act(() => result.current.onSearchTermSubmit("wiki"));

      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(2));
      expect(lastCatalogue().like).toBe("%wiki%");
    });

    it("asks for exactly the fields the list reads", async () => {
      // Each unread nested field costs the Gateway extra lookups.
      renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));

      expect([...lastCatalogue().project.fields].sort()).toEqual(
        fieldsRead(mapApiDatasetToDataset, [FULL_DATASET, BARE_DATASET]),
      );
    });
  });

  describe("Smart search in a collection", () => {
    it("asks discovery for the collection only", async () => {
      api.searchCrossDataset.mockResolvedValue({
        result: [
          {
            dataset: {
              id: "s1",
              name: "Rain",
              collections: [{ id: "col-1", name: "Weather" }],
            },
          },
        ],
      });
      const { result } = renderSearch({ kind: "collection", id: "col-1" });
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));
      expect(lastCatalogue().collectionIds).toEqual(["col-1"]);

      act(() => result.current.onSearchTermChange("rain in Crete"));
      act(() => result.current.onSmartSearchToggle(true));

      await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalled());
      const [payload] = api.searchCrossDataset.mock.calls[0];
      expect(payload.collectionIds).toEqual(["col-1"]);
      expect(payload.query).toBe("rain in Crete");
      await waitFor(() =>
        expect(result.current.datasets.map((d) => d.id)).toEqual(["s1"]),
      );
    });

    it("drops Smart results from outside the collection", async () => {
      // Dev discovery does not always honour collectionIds.
      api.searchCrossDataset.mockResolvedValue({
        result: [
          {
            dataset: {
              id: "in",
              name: "Wiki",
              collections: [{ id: "col-1", name: "Language" }],
            },
          },
          { dataset: { id: "none", name: "Books", collections: [] } },
          {
            dataset: {
              id: "other",
              name: "Rain",
              collections: [{ id: "col-2", name: "Weather" }],
            },
          },
        ],
      });
      const { result } = renderSearch({ kind: "collection", id: "col-1" });
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));

      act(() => result.current.onSearchTermChange("wikipedia text"));
      act(() => result.current.onSmartSearchToggle(true));

      await waitFor(() =>
        expect(result.current.datasets.map((d) => d.id)).toEqual(["in"]),
      );
    });

    it("keeps every Smart result for the whole catalogue", async () => {
      api.searchCrossDataset.mockResolvedValue({
        result: [
          { dataset: { id: "a", name: "A", collections: [] } },
          {
            dataset: {
              id: "b",
              name: "B",
              collections: [{ id: "col-2", name: "Weather" }],
            },
          },
        ],
      });
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));

      act(() => result.current.onSearchTermChange("rain in Crete"));
      act(() => result.current.onSmartSearchToggle(true));

      await waitFor(() =>
        expect(result.current.datasets.map((d) => d.id)).toEqual(["a", "b"]),
      );
    });

    it("sends no collection filter for the whole catalogue", async () => {
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));

      act(() => result.current.onSearchTermChange("rain in Crete"));
      act(() => result.current.onSmartSearchToggle(true));

      await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalled());
      expect(api.searchCrossDataset.mock.calls[0][0].collectionIds).toBe(
        undefined,
      );
    });

    it("asks discovery for exactly the fields the list reads", async () => {
      // Each unread nested field costs the Gateway extra lookups.
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));

      act(() => result.current.onSearchTermChange("rain in Crete"));
      act(() => result.current.onSmartSearchToggle(true));

      await waitFor(() => expect(api.searchCrossDataset).toHaveBeenCalled());
      const { fields } = api.searchCrossDataset.mock.calls[0][0].project;
      expect([...fields].sort()).toEqual(
        fieldsRead(
          (result) => mapDiscoveryResults([result]),
          [
            {
              dataset: FULL_DATASET,
              maxSimilarity: 0.9,
              hits: [{ content: "Rain fell", similarity: 0.9 }],
            },
            { dataset: BARE_DATASET, hits: [{}] },
          ],
        ),
      );
    });

    it("loads each managed member once without counting fixed batches", async () => {
      const members = Array.from({ length: 101 }, (_, i) => ({
        id: String(i),
      }));
      api.queryUserCollections.mockResolvedValue({
        items: [
          { id: "mine", name: "Books", datasets: [...members, members[0]] },
        ],
      });
      api.queryDatasets.mockImplementation(
        async ({ ids }: { ids: string[] }) => ({
          items: ids.map((id) => ({ id, name: id })),
        }),
      );

      const { result } = renderSearch({ kind: "managed", id: "mine" });
      await waitFor(() => expect(result.current.datasets).toHaveLength(101));
      const batches = api.queryDatasets.mock.calls.map(([query]) => query);
      expect(batches.map((query) => query.ids.length)).toEqual([100, 1]);
      for (const query of batches) {
        expect(query).not.toHaveProperty("Metadata.CountAll");
      }
    });

    it("lists a custom collection once whatever the search controls say", async () => {
      api.queryUserCollections.mockResolvedValue({
        items: [{ id: "mine", name: "Mine", datasets: [{ id: "a" }] }],
      });
      api.queryDatasets.mockResolvedValue({ items: [{ id: "a", name: "A" }] });
      const { result } = renderSearch({ kind: "managed", id: "mine" });
      await waitFor(() => expect(result.current.datasets).toHaveLength(1));

      act(() => result.current.onSearchTermChange("rain in Crete"));
      act(() => result.current.onSmartSearchToggle(true));
      act(() => result.current.onSortByChange("name-desc"));
      await act(async () => {});

      expect(api.queryUserCollections).toHaveBeenCalledTimes(1);
      expect(api.searchCrossDataset).not.toHaveBeenCalled();
      expect(result.current.datasets).toHaveLength(1);
    });
  });

  describe("switching collections", () => {
    it("clears the search and lists the new collection once", async () => {
      const { result, rerender } = renderSearch({
        kind: "collection",
        id: "col-1",
      });
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));
      act(() => result.current.onSearchTermSubmit("rain"));
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(2));

      rerender({ scope: { kind: "collection", id: "col-2" } });

      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(3));
      await act(async () => {});
      expect(api.queryDatasets).toHaveBeenCalledTimes(3);
      expect(result.current.searchTerm).toBe("");
      expect(result.current.appliedSearchTerm).toBe("");
      expect(lastCatalogue().like).toBe(undefined);
      expect(lastCatalogue().collectionIds).toEqual(["col-2"]);
    });

    it("keeps a search submitted while the scope was still unknown", async () => {
      const { result, rerender } = renderSearch(null);
      act(() => result.current.onSearchTermChange("rain"));
      act(() => result.current.onSearchTermSubmit());

      rerender({ scope: { kind: "collection", id: "col-1" } });

      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));
      expect(lastCatalogue().like).toBe("%rain%");
      expect(result.current.searchTerm).toBe("rain");
    });

    it("clears the search when a collection opens from all datasets", async () => {
      const { result, rerender } = renderSearch(ALL);
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));
      act(() => result.current.onSearchTermSubmit("rain"));
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(2));

      rerender({ scope: { kind: "collection", id: "col-1" } });

      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(3));
      expect(lastCatalogue().like).toBe(undefined);
      expect(result.current.searchTerm).toBe("");
    });

    it("asks for nothing while the scope is unknown", async () => {
      const { rerender } = renderSearch(null);
      await act(async () => {});
      expect(api.queryDatasets).not.toHaveBeenCalled();

      rerender({ scope: { kind: "collection", id: "col-1" } });

      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));
    });
  });

  describe("failures", () => {
    it("reports a failed list without the Gateway's own text", async () => {
      api.queryDatasets.mockRejectedValue(
        new Error("Server error (500): NullReferenceException at Lookup"),
      );
      const { result } = renderSearch({ kind: "collection", id: "col-1" });

      await waitFor(() =>
        expect(result.current.error).toEqual({
          text: "Failed to fetch datasets",
        }),
      );
      expect(result.current.isLoading).toBe(false);
    });

    it("shows the classified Gateway message for a failed catalogue", async () => {
      api.queryDatasets.mockRejectedValue(
        gatewayErrorFromResponse(
          424,
          upstreamFailureBody(503, "DataManagement"),
        ),
      );
      const { result } = renderSearch();

      await waitFor(() =>
        expect(result.current.error).toEqual({
          text: "The service is temporarily unavailable.",
          reference: CORRELATION_ID,
        }),
      );
    });

    it("logs a classified failure's details without its message text", async () => {
      const quoted = "No rainfall column matches 'my private question'.";
      api.queryDatasets.mockRejectedValue(
        gatewayErrorFromResponse(
          424,
          commonErrorBody({ causes: [serviceCause({ message: quoted })] }),
        ),
      );
      const { result } = renderSearch();

      await waitFor(() => expect(result.current.error?.text).toBe(quoted));
      expect(logError).toHaveBeenCalledTimes(1);
      const logged = JSON.stringify(vi.mocked(logError).mock.calls);
      expect(logged).not.toContain("my private question");
      expect(logged).not.toContain(GATEWAY_UPSTREAM_FAILED);
      expect(vi.mocked(logError).mock.calls[0][2]).toMatchObject({
        status: 424,
        code: 104,
        source: "in-dataset-discovery",
        upstreamStatus: 400,
        correlationId: CORRELATION_ID,
      });
    });

    it("clears the earlier list when a new search fails", async () => {
      api.queryDatasets.mockResolvedValueOnce({
        items: [{ id: "old", name: "Old" }],
        count: 1,
      });
      const { result } = renderSearch();
      await waitFor(() =>
        expect(result.current.datasets.map((d) => d.id)).toEqual(["old"]),
      );
      api.queryDatasets.mockRejectedValueOnce(new Error("500"));

      act(() => result.current.onSearchTermSubmit("rain"));

      await waitFor(() =>
        expect(result.current.error).toEqual({
          text: "Failed to fetch datasets",
        }),
      );
      expect(result.current.datasets).toEqual([]);
    });

    it("clears the earlier list when Smart search fails", async () => {
      api.queryDatasets.mockResolvedValueOnce({
        items: [{ id: "old", name: "Old" }],
        count: 1,
      });
      api.searchCrossDataset.mockRejectedValueOnce(
        gatewayErrorFromResponse(424, upstreamFailureBody(503, "Discovery")),
      );
      const { result } = renderSearch();
      await waitFor(() =>
        expect(result.current.datasets.map((d) => d.id)).toEqual(["old"]),
      );

      act(() => result.current.onSearchTermChange("rain in Crete"));
      act(() => result.current.onSmartSearchToggle(true));

      await waitFor(() =>
        expect(result.current.error).toEqual({
          text: ApiErrorMessage.SMART_SEARCH_FAILED,
          reference: CORRELATION_ID,
        }),
      );
      expect(result.current.datasets).toEqual([]);
    });

    it("keeps the Smart search message without a reference when no response came", async () => {
      api.searchCrossDataset.mockRejectedValueOnce(
        gatewayErrorFromNetworkFailure(new TypeError("Failed to fetch")),
      );
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalled());

      act(() => result.current.onSearchTermChange("rain in Crete"));
      act(() => result.current.onSmartSearchToggle(true));

      await waitFor(() =>
        expect(result.current.error).toEqual({
          text: ApiErrorMessage.SMART_SEARCH_FAILED,
        }),
      );
    });

    it("ignores a failure that arrives after a newer search succeeded", async () => {
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));
      let failRain: (err: Error) => void = () => {};
      api.queryDatasets.mockImplementationOnce(
        () => new Promise((_, reject) => (failRain = reject)),
      );
      api.queryDatasets.mockResolvedValueOnce({
        items: [{ id: "snow", name: "Snow" }],
        count: 1,
      });

      act(() => result.current.onSearchTermSubmit("rain"));
      act(() => result.current.onSearchTermSubmit("snow"));
      await waitFor(() =>
        expect(result.current.datasets.map((d) => d.id)).toEqual(["snow"]),
      );
      await act(async () => failRain(new Error("timeout")));

      expect(result.current.error).toBeNull();
      expect(result.current.datasets.map((d) => d.id)).toEqual(["snow"]);
    });

    it("reports a failed custom collection the same way", async () => {
      api.queryUserCollections.mockRejectedValue(
        new Error("Server error (500): stack trace"),
      );
      const { result } = renderSearch({ kind: "managed", id: "mine" });

      await waitFor(() =>
        expect(result.current.error).toEqual({
          text: "Failed to fetch datasets",
        }),
      );
    });

    it("shows the classified Gateway message for a failed step too", async () => {
      const outage = gatewayErrorFromResponse(
        424,
        upstreamFailureBody(503, "DataManagement"),
      );
      api.queryUserCollections.mockResolvedValue({
        items: [{ id: "mine", name: "Mine", datasets: [{ id: "a" }] }],
      });
      api.queryDatasets.mockRejectedValue(outage);
      const { result } = renderSearch({ kind: "managed", id: "mine" });

      await waitFor(() =>
        expect(result.current.error).toEqual({
          text: outage.message,
          reference: CORRELATION_ID,
        }),
      );
    });

    it("says which step failed when a custom collection's details fail", async () => {
      api.queryUserCollections.mockResolvedValue({
        items: [{ id: "mine", name: "Mine", datasets: [{ id: "a" }] }],
      });
      api.queryDatasets.mockRejectedValue(new Error("500"));
      const { result } = renderSearch({ kind: "managed", id: "mine" });

      await waitFor(() =>
        expect(result.current.error).toEqual({
          text: ApiErrorMessage.FETCH_DATASET_DETAILS_FAILED,
        }),
      );
      expect(result.current.datasets).toEqual([]);
    });

    it("asks the user to sign in again without a token and requests nothing", async () => {
      api.hasToken = false;
      const { result } = renderSearch();

      await waitFor(() =>
        expect(result.current.error).toEqual({
          text: ApiErrorMessage.NO_AUTH_TOKEN_FOUND,
        }),
      );
      expect(api.queryDatasets).not.toHaveBeenCalled();
    });

    it("tries again after a failure even when nothing else changed", async () => {
      api.queryDatasets.mockRejectedValueOnce(new Error("500"));
      const { result } = renderSearch();
      await waitFor(() =>
        expect(result.current.error).toEqual({
          text: "Failed to fetch datasets",
        }),
      );

      // An empty box: the Smart toggle leaves the catalogue request as it was.
      act(() => result.current.onSmartSearchToggle(true));

      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(result.current.error).toBeNull());
    });
  });

  describe("load more", () => {
    it("keeps every dataset already listed", async () => {
      api.queryDatasets.mockResolvedValueOnce({
        items: [{ name: "No id" }],
        count: 2,
      });
      api.queryDatasets.mockResolvedValueOnce({
        items: [{ id: "b", name: "B" }],
        count: 2,
      });
      const { result } = renderSearch();
      await waitFor(() => expect(result.current.hasMore).toBe(true));

      await act(async () => result.current.onLoadMore());

      expect(result.current.datasets.map((d) => d.title)).toEqual([
        "B",
        "No id",
      ]);
    });
  });

  describe("field-of-science filter", () => {
    // Which values a selection sends is unit tested with
    // `fieldOfScienceFilterValues`; these tests cover the wiring.
    const VOCABULARY = {
      hierarchy: [
        {
          ordinal: 1,
          code: "1",
          name: "NATURAL SCIENCES",
          children: [
            { ordinal: 1, code: "1.1", name: "MATHEMATICS" },
            {
              ordinal: 2,
              code: "1.2",
              name: "COMPUTER AND INFORMATION SCIENCES",
            },
          ],
        },
      ],
    };

    beforeEach(() => {
      clearVocabularyCache();
      api.getFieldsOfScience.mockResolvedValue(VOCABULARY);
    });

    afterEach(() => clearVocabularyCache());

    const applyFields = async (fieldsOfScience: string[]) => {
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));
      act(() =>
        result.current.onApplyFilters({
          ...getDefaultFilters(),
          fieldsOfScience,
        }),
      );
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(2));
      return result;
    };

    it("sends the selected field's name and its code", async () => {
      await applyFields(["1.1"]);

      expect(lastCatalogue().fieldsOfScience).toEqual(["MATHEMATICS", "1.1"]);
    });

    it.each([
      [
        "fails",
        () => api.getFieldsOfScience.mockRejectedValue(new Error("503")),
      ],
      [
        "is empty",
        () => api.getFieldsOfScience.mockResolvedValue({ hierarchy: [] }),
      ],
    ])(
      "reports the filter as failed instead of sending codes alone when the vocabulary %s",
      async (_, vocabulary) => {
        vocabulary();
        const { result } = renderSearch();
        await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));

        act(() =>
          result.current.onApplyFilters({
            ...getDefaultFilters(),
            fieldsOfScience: ["1.1"],
          }),
        );

        await waitFor(() =>
          expect(result.current.error).toEqual({
            text: ApiErrorMessage.FETCH_FIELDS_OF_SCIENCE_FAILED,
          }),
        );
        expect(api.queryDatasets).toHaveBeenCalledTimes(1);
        expect(result.current.datasets).toEqual([]);
        expect(logError).toHaveBeenCalledTimes(1);
      },
    );

    it("shows the classified message when the vocabulary request fails at the Gateway", async () => {
      api.getFieldsOfScience.mockRejectedValue(
        gatewayErrorFromResponse(424, upstreamFailureBody(503)),
      );
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));

      act(() =>
        result.current.onApplyFilters({
          ...getDefaultFilters(),
          fieldsOfScience: ["1.1"],
        }),
      );

      await waitFor(() =>
        expect(result.current.error).toEqual({
          text: ApiErrorMessage.GATEWAY_UNAVAILABLE,
          reference: CORRELATION_ID,
        }),
      );
      expect(api.queryDatasets).toHaveBeenCalledTimes(1);
    });

    it("keeps the name and the code on the next page", async () => {
      api.queryDatasets.mockResolvedValue({
        items: [{ id: "a", name: "A" }],
        count: 2,
      });
      const result = await applyFields(["1.1"]);
      await waitFor(() => expect(result.current.hasMore).toBe(true));

      await act(async () => result.current.onLoadMore());

      expect(api.queryDatasets).toHaveBeenCalledTimes(3);
      expect(lastCatalogue().fieldsOfScience).toEqual(["MATHEMATICS", "1.1"]);
    });

    it("sends no field of science once the filter is cleared", async () => {
      const result = await applyFields(["1.1"]);

      act(() => result.current.onApplyFilters(getDefaultFilters()));
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(3));

      expect(lastCatalogue()).not.toHaveProperty("fieldsOfScience");
    });
  });

  describe("switching Smart search", () => {
    it("sends nothing when the box is empty and sort and filters are default", async () => {
      const { result } = renderSearch();
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      act(() => result.current.onSmartSearchToggle(true));
      act(() => result.current.onSmartSearchToggle(false));
      await act(async () => {});

      expect(api.queryDatasets).toHaveBeenCalledTimes(1);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isSmartSearchEnabled).toBe(false);
    });

    it("keeps the loaded list when nothing is sent", async () => {
      api.queryDatasets.mockResolvedValueOnce({
        items: [{ id: "a", name: "A" }],
        count: 30,
      });
      const { result } = renderSearch();
      await waitFor(() => expect(result.current.datasets).toHaveLength(1));

      act(() => result.current.onSmartSearchToggle(true));
      await act(async () => {});

      expect(result.current.datasets.map((d) => d.id)).toEqual(["a"]);
      expect(lastCatalogue().Metadata.CountAll).toBe(true);
      expect(result.current.hasMore).toBe(true);
    });

    it("lists again when Smart search drops a non-default sort", async () => {
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));
      act(() => result.current.onSortByChange("datePublished-desc"));
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(2));

      act(() => result.current.onSmartSearchToggle(true));

      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(3));
      expect(lastCatalogue().Order).toEqual({ Items: ["+name"] });
    });

    it("lists the catalogue again after Smart results, even for the same request", async () => {
      api.searchCrossDataset.mockResolvedValue({
        result: [{ dataset: { id: "s1", name: "Smart" } }],
      });
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));
      act(() => result.current.onSearchTermChange("rain"));
      act(() => result.current.onSmartSearchToggle(true));
      await waitFor(() =>
        expect(result.current.datasets.map((d) => d.id)).toEqual(["s1"]),
      );

      // The box is emptied, then Smart is switched off: the request matches
      // the first one, but the list on screen is Smart results.
      act(() => result.current.onSearchTermChange(""));
      act(() => result.current.onSmartSearchToggle(false));

      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(2));
    });

    it("still searches when the same text is submitted again", async () => {
      const { result } = renderSearch();
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(1));

      act(() => result.current.onSearchTermSubmit("rain"));
      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(2));
      act(() => result.current.onSearchTermSubmit("rain"));

      await waitFor(() => expect(api.queryDatasets).toHaveBeenCalledTimes(3));
    });
  });
});
