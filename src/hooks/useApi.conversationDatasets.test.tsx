import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayError } from "@/lib/gatewayError";

const mockUseSession = vi.fn();

vi.mock("next-auth/react", () => ({
  useSession: () => mockUseSession(),
  getSession: vi.fn(),
}));

import { useApi } from "./useApi";

const API_BASE = "https://gateway.test/dg";
const CONV = "c0ffee00-0000-4000-8000-000000000001";
const A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";
const B = "b7c1e4a2-9d38-4f60-8c25-1a7e3b9d05f4";

const respond = (body: unknown, status = 200) =>
  vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify(body), { status }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  window.__env = { ...window.__env, DATAGEMS_API_BASE_URL: API_BASE };
  mockUseSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "token-1", user: { id: "u-1" } },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useApi() conversation paths", () => {
  const CRAFTED = "x?f=name#y";
  const ENCODED = "/dg/gw/api/conversation/x%3Ff%3Dname%23y";

  it("keeps the ID inside the path when reading a conversation", async () => {
    const fetchMock = respond({ id: CRAFTED });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApi());

    await result.current.getConversation(CRAFTED, "?f=id");

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe(ENCODED);
    expect(url.searchParams.getAll("f")).toEqual(["id"]);
  });

  it("keeps the ID inside the path when deleting a conversation", async () => {
    const fetchMock = respond({});
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApi());

    await result.current.deleteConversation(CRAFTED);

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe(ENCODED);
    expect(url.search).toBe("");
  });
});

describe("useApi().getConversationDatasetLinks", () => {
  it("keeps the conversation ID inside the path", async () => {
    const fetchMock = respond({ eTag: "tag-1", datasets: [] });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApi());

    await result.current.getConversationDatasetLinks("x?f=name#y");

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe("/dg/gw/api/conversation/x%3Ff%3Dname%23y");
    expect(url.searchParams.getAll("f")).toEqual([
      "eTag",
      "datasets.id",
      "datasets.eTag",
      "datasets.dataset.id",
    ]);
  });

  it("reads only the conversation's ETag and its dataset links", async () => {
    const fetchMock = respond({
      eTag: "tag-1",
      datasets: [
        { id: "link-a", eTag: "la", dataset: { id: A } },
        { id: "link-b", eTag: "lb", dataset: { id: B } },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getConversationDatasetLinks(CONV),
    ).resolves.toEqual({
      eTag: "tag-1",
      links: [
        { id: "link-a", eTag: "la", datasetId: A },
        { id: "link-b", eTag: "lb", datasetId: B },
      ],
    });

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe(`/dg/gw/api/conversation/${CONV}`);
    // The read model names the links `datasets`; `conversationDatasets` is
    // only the write model's name.
    expect(url.searchParams.getAll("f")).toEqual([
      "eTag",
      "datasets.id",
      "datasets.eTag",
      "datasets.dataset.id",
    ]);
    expect(fetchMock.mock.calls[0][1]?.method).toBe("GET");
  });

  it("reads a conversation without links as an empty list", async () => {
    vi.stubGlobal("fetch", respond({ eTag: "tag-1" }));
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getConversationDatasetLinks(CONV),
    ).resolves.toEqual({ eTag: "tag-1", links: [] });
  });

  it("leaves out links without an id, an ETag or a dataset", async () => {
    vi.stubGlobal(
      "fetch",
      respond({
        eTag: "tag-1",
        datasets: [
          { id: "link-a", eTag: "la", dataset: { id: A } },
          { id: "link-x", eTag: "lx" },
          { eTag: "ly", dataset: { id: B } },
          { id: "link-z", dataset: { id: B } },
          null,
        ],
      }),
    );
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getConversationDatasetLinks(CONV),
    ).resolves.toEqual({
      eTag: "tag-1",
      links: [{ id: "link-a", eTag: "la", datasetId: A }],
    });
  });

  it("fails when the Gateway returns no ETag", async () => {
    vi.stubGlobal("fetch", respond({ datasets: [] }));
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getConversationDatasetLinks(CONV),
    ).rejects.toThrow();
  });
});

describe("useApi().patchConversationDatasets", () => {
  it("sends the links as given: kept ones with their id and ETag, new ones without", async () => {
    const fetchMock = respond({ id: CONV, eTag: "tag-1" });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApi());

    await result.current.patchConversationDatasets(
      CONV,
      [
        { id: "link-a", datasetId: A, eTag: "la" },
        { id: null, datasetId: B },
      ],
      "tag-1",
    );

    const [input, init] = fetchMock.mock.calls[0];
    const url = new URL(String(input));
    expect(url.pathname).toBe("/dg/gw/api/conversation/me/patch/dataset");
    expect(url.searchParams.getAll("f")).toEqual(["id", "eTag"]);
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      id: CONV,
      conversationDatasets: [
        { id: "link-a", datasetId: A, eTag: "la" },
        { id: null, datasetId: B },
      ],
      eTag: "tag-1",
    });
  });

  it("sends an empty list for an empty selection", async () => {
    const fetchMock = respond({ id: CONV });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApi());

    await result.current.patchConversationDatasets(CONV, [], "tag-1");

    expect(
      JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).conversationDatasets,
    ).toEqual([]);
  });

  it("throws the Gateway error with its code", async () => {
    vi.stubGlobal(
      "fetch",
      respond({ code: 107, message: "etag conflict" }, 400),
    );
    const { result } = renderHook(() => useApi());

    const error = await result.current
      .patchConversationDatasets(CONV, [{ id: null, datasetId: A }], "old")
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(GatewayError);
    expect((error as GatewayError).details.code).toBe(107);
  });
});
