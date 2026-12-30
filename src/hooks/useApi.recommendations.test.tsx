import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockUseSession = vi.fn();

vi.mock("next-auth/react", () => ({
  useSession: () => mockUseSession(),
  getSession: vi.fn(),
}));

vi.mock("@/lib/logger", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/logger")>();
  return {
    ...actual,
    logApiError: vi.fn(),
    logApiRequest: vi.fn(),
    logApiResponse: vi.fn(),
    logWarn: vi.fn(),
  };
});

import { getSession } from "next-auth/react";
import { GatewayError } from "@/lib/gatewayError";
import {
  CORRELATION_ID,
  commonErrorBody,
  upstreamErrorCause,
} from "@/lib/gatewayError.fixtures";
import {
  logApiError,
  logApiRequest,
  logApiResponse,
  logWarn,
} from "@/lib/logger";
import { useApi } from "./useApi";

const API_BASE = "https://gateway.test/dg";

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

describe("useApi().getRecommendNextQueries", () => {
  const answerWith = (body: unknown) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
    );

  it("asks only with the question, so the call is not recorded in a conversation", async () => {
    answerWith({ result: [{ query: "Rainfall in Patras?" }] });
    const { result } = renderHook(() => useApi());

    await result.current.getRecommendNextQueries("rainfall in Athens");

    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(String(url)).toMatch(/\/search\/recommend$/);
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      query: "rainfall in Athens",
      project: { fields: ["query"] },
    });
  });

  it("sends the caller's signal so a stale request can be cancelled", async () => {
    answerWith({ result: [] });
    const { result } = renderHook(() => useApi());
    const controller = new AbortController();

    await result.current.getRecommendNextQueries("rainfall in Athens", {
      signal: controller.signal,
    });

    expect(vi.mocked(fetch).mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it("logs the endpoint and the count, never the question or the suggestions", async () => {
    answerWith({ result: [{ query: "Rainfall in Patras?" }] });
    const { result } = renderHook(() => useApi());

    await result.current.getRecommendNextQueries("rainfall in Athens");

    expect(logApiRequest).toHaveBeenCalledWith("getRecommendNextQueries", {
      endpoint: "/search/recommend",
    });
    expect(logApiResponse).toHaveBeenCalledWith("getRecommendNextQueries", {
      queriesCount: 1,
    });
  });

  it("rejects with a warning, not an error log, when the Gateway fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "System error" }), {
            status: 500,
          }),
      ),
    );
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getRecommendNextQueries("rainfall in Athens"),
    ).rejects.toThrow(
      // Classified copy, never the Gateway's own error text.
      /^The service is temporarily unavailable\.$/,
    );

    expect(logApiError).not.toHaveBeenCalled();
    // Status only: a Gateway message can echo the user's query.
    expect(logWarn).toHaveBeenCalledWith("Query recommendations unavailable", {
      status: 500,
    });
  });

  it("warns without a Gateway message when the error body is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Bad gateway", { status: 502 })),
    );
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getRecommendNextQueries("rainfall in Athens"),
    ).rejects.toThrow();

    expect(logApiError).not.toHaveBeenCalled();
    expect(logWarn).toHaveBeenCalledWith(
      "Query recommendations unavailable",
      expect.objectContaining({ status: 502 }),
    );
  });

  it.each([
    ["the network fails", new TypeError("Failed to fetch"), "TypeError"],
    [
      "the request times out",
      new DOMException("Timed out", "TimeoutError"),
      "TimeoutError",
    ],
  ])(
    "rejects with a warning, not an error log, when %s",
    async (_case, rejection, cause) => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(rejection));
      const { result } = renderHook(() => useApi());

      await expect(
        result.current.getRecommendNextQueries("rainfall in Athens"),
      ).rejects.toBeInstanceOf(GatewayError);

      expect(logApiError).not.toHaveBeenCalled();
      expect(logWarn).toHaveBeenCalledExactlyOnceWith(
        "Query recommendations unavailable",
        { status: null, endpoint: "/search/recommend", cause },
      );
    },
  );

  it("logs nothing when the caller cancels the request", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new DOMException("Aborted", "AbortError")),
    );
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getRecommendNextQueries("rainfall in Athens"),
    ).rejects.toThrow("Aborted");

    expect(logApiError).not.toHaveBeenCalled();
    expect(logWarn).not.toHaveBeenCalled();
  });
});

describe("useApi().getDatasetRecommendations", () => {
  const respond = (status: number, body: unknown) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    );

  it("returns the datasets, mapped for display, when the recommender answers with some", async () => {
    respond(200, [{ id: "r1", name: "Alpha", license: "MIT" }]);
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getDatasetRecommendations("d1"),
    ).resolves.toMatchObject({
      status: "datasets",
      datasets: [{ id: "r1", title: "Alpha", license: "MIT" }],
    });
  });

  it("keeps at most six datasets when the answer holds more", async () => {
    respond(
      200,
      Array.from({ length: 7 }, (_, i) => ({ id: `r${i}`, name: `D${i}` })),
    );
    const { result } = renderHook(() => useApi());

    const answer = await result.current.getDatasetRecommendations("d1");

    expect(answer.status === "datasets" && answer.datasets).toHaveLength(6);
  });

  it("asks for six recommendations of the given dataset with the bearer token", async () => {
    respond(200, []);
    const { result } = renderHook(() => useApi());

    await result.current.getDatasetRecommendations("d 1");

    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(String(url)).toContain(
      `${API_BASE}/gw/api/search/dataset/d%201/recommend?`,
    );
    expect(String(url)).toContain("n=6");
    expect(String(url)).toContain("f=license");
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer token-1",
    );
  });

  // Only what the card shows (and the id it opens); new fields are a choice.
  it("asks only for the fields the card shows", async () => {
    respond(200, []);
    const { result } = renderHook(() => useApi());

    await result.current.getDatasetRecommendations("d1");

    const query = new URL(String(vi.mocked(fetch).mock.calls[0][0]))
      .searchParams;
    expect(query.getAll("f")).toEqual([
      "id",
      "name",
      "description",
      "license",
      "collections.id",
      "collections.name",
    ]);
    expect(query.get("n")).toBe("6");
  });

  it("returns none when the recommender answers with an empty list", async () => {
    respond(200, []);
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getDatasetRecommendations("d1"),
    ).resolves.toEqual({ status: "none" });
  });

  // An answer outside the contract is unknown, not "none": fail closed.
  it("returns failed when a successful answer is not a list", async () => {
    respond(200, { items: [] });
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getDatasetRecommendations("d1"),
    ).resolves.toEqual({ status: "failed" });
  });

  it("returns no access on 401 and does not sign the user out", async () => {
    respond(401, { code: 101, error: "insufficient rights" });
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getDatasetRecommendations("d1"),
    ).resolves.toEqual({ status: "noAccess" });
    // Only the recommend call: no session refresh, no sign-out round trip.
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(getSession).not.toHaveBeenCalled();
  });

  // The Gateway answers 403 when its censor refuses the requested dataset
  // fields: a refusal like 401, not an outage.
  it("returns no access on 403 and does not sign the user out", async () => {
    respond(403, { code: 102, error: "forbidden" });
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getDatasetRecommendations("d1"),
    ).resolves.toEqual({ status: "noAccess" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(getSession).not.toHaveBeenCalled();
  });

  it.each([424, 404, 500, 502])("returns failed on HTTP %i", async (status) => {
    respond(status, { code: 104, error: "System error" });
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getDatasetRecommendations("d1"),
    ).resolves.toEqual({
      status: "failed",
      failure: expect.any(GatewayError),
    });
  });

  it("keeps the Gateway's error of a failed request", async () => {
    respond(
      424,
      commonErrorBody({ causes: [upstreamErrorCause(500, "dataset-recsys")] }),
    );
    const { result } = renderHook(() => useApi());

    const answer = await result.current.getDatasetRecommendations("d1");
    expect(answer.status === "failed" && answer.failure?.correlationId).toBe(
      CORRELATION_ID,
    );
  });

  it("returns failed when the request cannot be sent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getDatasetRecommendations("d1"),
    ).resolves.toEqual({ status: "failed" });
  });

  it("sends the caller's signal so leaving the page cancels the request", async () => {
    respond(200, []);
    const { result } = renderHook(() => useApi());
    const controller = new AbortController();

    await result.current.getDatasetRecommendations("d1", {
      signal: controller.signal,
    });

    expect(vi.mocked(fetch).mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it("logs no error when the caller cancels the request", async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        controller.abort();
        throw new DOMException("Aborted", "AbortError");
      }),
    );
    const { result } = renderHook(() => useApi());

    await result.current.getDatasetRecommendations("d1", {
      signal: controller.signal,
    });

    expect(logApiError).not.toHaveBeenCalled();
  });

  it("returns failed when a successful answer is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>", { status: 200 })),
    );
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getDatasetRecommendations("d1"),
    ).resolves.toEqual({ status: "failed" });
  });

  it("returns failed without calling the Gateway when the id cannot go in a URL", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const { result } = renderHook(() => useApi());

    // A lone surrogate makes encodeURIComponent throw a URIError.
    await expect(
      result.current.getDatasetRecommendations("\uD800"),
    ).resolves.toEqual({ status: "failed" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns failed without calling the Gateway when there is no session token", async () => {
    mockUseSession.mockReturnValue({ status: "unauthenticated", data: null });
    vi.stubGlobal("fetch", vi.fn());
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getDatasetRecommendations("d1"),
    ).resolves.toEqual({ status: "failed" });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("useApi().getDatasetFeatures", () => {
  const respond = (status: number, body: unknown) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    );

  it("asks for the dataset's features with the bearer token and returns the flags", async () => {
    respond(200, {
      id: "d 1",
      features: { profiled: true, packaged: false, recommendation: false },
    });
    const { result } = renderHook(() => useApi());

    await expect(result.current.getDatasetFeatures("d 1")).resolves.toEqual({
      profiled: true,
      packaged: false,
      recommendation: false,
    });
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(String(url)).toBe(
      `${API_BASE}/gw/api/dataset/d%201?f=id&f=features`,
    );
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer token-1",
    );
  });

  it("returns unread on 401 and does not sign the user out", async () => {
    respond(401, { code: 101, error: "insufficient rights" });
    const { result } = renderHook(() => useApi());

    await expect(result.current.getDatasetFeatures("d1")).resolves.toEqual({
      unread: true,
      failure: expect.any(GatewayError),
    });
    // Only the features call: no session refresh, no sign-out round trip.
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(getSession).not.toHaveBeenCalled();
  });

  it("keeps the Gateway's error when the features cannot be read", async () => {
    respond(
      424,
      commonErrorBody({ causes: [upstreamErrorCause(500, "dataset-recsys")] }),
    );
    const { result } = renderHook(() => useApi());

    const answer = await result.current.getDatasetFeatures("d1");
    expect("unread" in answer && answer.failure?.correlationId).toBe(
      CORRELATION_ID,
    );
  });

  it.each([403, 404, 424, 500])("returns unread on HTTP %i", async (status) => {
    respond(status, { code: 104, error: "System error" });
    const { result } = renderHook(() => useApi());

    await expect(result.current.getDatasetFeatures("d1")).resolves.toEqual({
      unread: true,
      failure: expect.any(GatewayError),
    });
  });

  it("sends the caller's signal so leaving the page cancels the request", async () => {
    respond(200, { id: "d1", features: { recommendation: true } });
    const { result } = renderHook(() => useApi());
    const controller = new AbortController();

    await result.current.getDatasetFeatures("d1", {
      signal: controller.signal,
    });

    expect(vi.mocked(fetch).mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it("logs no error when the caller cancels the request", async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        controller.abort();
        throw new DOMException("Aborted", "AbortError");
      }),
    );
    const { result } = renderHook(() => useApi());

    await expect(
      result.current.getDatasetFeatures("d1", { signal: controller.signal }),
    ).resolves.toEqual({ unread: true });
    expect(logApiError).not.toHaveBeenCalled();
  });

  it("returns unread when the answer has no features", async () => {
    respond(200, { id: "d1" });
    const { result } = renderHook(() => useApi());

    await expect(result.current.getDatasetFeatures("d1")).resolves.toEqual({
      unread: true,
    });
  });

  it("returns unread when a successful answer is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>", { status: 200 })),
    );
    const { result } = renderHook(() => useApi());

    await expect(result.current.getDatasetFeatures("d1")).resolves.toEqual({
      unread: true,
    });
  });

  it("returns unread when the request cannot be sent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const { result } = renderHook(() => useApi());

    await expect(result.current.getDatasetFeatures("d1")).resolves.toEqual({
      unread: true,
    });
  });

  it("returns unread without calling the Gateway when the id cannot go in a URL", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const { result } = renderHook(() => useApi());

    await expect(result.current.getDatasetFeatures("\uD800")).resolves.toEqual({
      unread: true,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns unread without calling the Gateway when there is no session token", async () => {
    mockUseSession.mockReturnValue({ status: "unauthenticated", data: null });
    vi.stubGlobal("fetch", vi.fn());
    const { result } = renderHook(() => useApi());

    await expect(result.current.getDatasetFeatures("d1")).resolves.toEqual({
      unread: true,
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});
