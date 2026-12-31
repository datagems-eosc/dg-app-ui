import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const getSession = vi.hoisted(() => vi.fn());
const useSession = vi.hoisted(() => vi.fn());

vi.mock("next-auth/react", () => ({
  useSession,
  getSession,
}));

import { publishSession } from "@/lib/auth/sharedRefresh";
import { GatewayError } from "@/lib/gatewayError";
import {
  CORRELATION_ID,
  commonErrorBody,
  upstreamErrorCause,
} from "@/lib/gatewayError.fixtures";
import { useApi } from "./useApi";

/**
 * The dataset details read goes through the same principal-checked 401 policy
 * as the original-file download (`useApi.download.test.tsx`).
 */
beforeEach(() => {
  publishSession(null);
  getSession.mockReset();
  useSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "test-token", user: { id: "user" } },
  });
  window.__env = {
    ...window.__env,
    DATAGEMS_API_BASE_URL: "https://gateway.test",
  };
});

afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
  });

it("keeps API callbacks stable and sends the new token after a same-account refresh", async () => {
  const fetch = vi.fn().mockImplementation(() => json({ id: "ds" }));
  vi.stubGlobal("fetch", fetch);
  const { result, rerender } = renderHook(() => useApi());
  const api = result.current;
  await api.getDatasetById("ds");

  useSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "refreshed-token", user: { id: "user" } },
  });
  rerender();

  for (const key of Object.keys(api) as Array<keyof typeof api>) {
    if (typeof api[key] === "function") {
      expect(result.current[key], key).toBe(api[key]);
    }
  }
  await api.getDatasetById("ds");
  expect(
    fetch.mock.calls.map(([, init]) =>
      new Headers(init.headers).get("Authorization"),
    ),
  ).toEqual(["Bearer test-token", "Bearer refreshed-token"]);
  expect(new Headers(fetch.mock.calls[1][1].headers).get("oauth2")).toBe(
    "refreshed-token",
  );
});

it("uploads with the new token through an already mounted progress callback", async () => {
  const setRequestHeader = vi.fn();
  vi.stubGlobal(
    "XMLHttpRequest",
    class extends EventTarget {
      upload = new EventTarget();
      status = 200;
      responseText = '["stored.csv"]';
      open() {}
      setRequestHeader = setRequestHeader;
      send() {
        this.dispatchEvent(new Event("load"));
      }
    },
  );
  const { result, rerender } = renderHook(() => useApi());
  const upload = result.current.uploadDatasetFiles;

  useSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "refreshed-token", user: { id: "user" } },
  });
  rerender();

  await expect(upload([new File(["data"], "local.csv")])).resolves.toEqual([
    "stored.csv",
  ]);
  expect(setRequestHeader).toHaveBeenCalledWith(
    "Authorization",
    "Bearer refreshed-token",
  );
  expect(setRequestHeader).toHaveBeenCalledWith("oauth2", "refreshed-token");
});

it("enables API callbacks when a token arrives and disables them on sign-out", async () => {
  const fetch = vi.fn().mockImplementation(() => json({ id: "ds" }));
  vi.stubGlobal("fetch", fetch);
  useSession.mockReturnValue({
    status: "authenticated",
    data: { user: { id: "user" } },
  });
  const { result, rerender } = renderHook(() => useApi());
  const unauthorized = result.current.getDatasetById;
  await expect(unauthorized("ds")).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();

  useSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "signed-in", user: { id: "user" } },
  });
  rerender();
  const authorized = result.current.getDatasetById;
  expect(authorized).not.toBe(unauthorized);
  await expect(authorized("ds")).resolves.toEqual({ id: "ds" });

  useSession.mockReturnValue({ status: "unauthenticated", data: null });
  rerender();
  expect(result.current.getDatasetById).not.toBe(authorized);
  await expect(result.current.getDatasetById("ds")).rejects.toThrow();
  await expect(authorized("ds")).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("uses the new account's token only in callbacks bound to that account", async () => {
  const fetch = vi.fn().mockImplementation(() => json({ id: "ds" }));
  vi.stubGlobal("fetch", fetch);
  const { result, rerender } = renderHook(() => useApi());
  const first = result.current.getDatasetById;

  useSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "other-token", user: { id: "other-user" } },
  });
  rerender();
  expect(result.current.getDatasetById).not.toBe(first);
  await expect(first("ds")).rejects.toThrow();
  await result.current.getDatasetById("ds");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(new Headers(fetch.mock.calls[0][1].headers).get("Authorization")).toBe(
    "Bearer other-token",
  );
});

it("passes the read's cancellation to the Gateway request", async () => {
  const fetch = vi.fn().mockResolvedValue(json({ id: "ds" }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useApi());
  const controller = new AbortController();
  await result.current.getDatasetById("ds", ["id"], {
    signal: controller.signal,
    principalId: "user",
  });
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining("/gw/api/dataset/ds"),
    expect.objectContaining({ signal: controller.signal }),
  );
});

it("does not replay a late 401 with another account's refreshed credentials", async () => {
  getSession.mockResolvedValue({
    accessToken: "another-token",
    user: { id: "another-user" },
  });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(json({ id: "another account's view" }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useApi());
  await expect(
    result.current.getDatasetById("ds", ["id"], {
      signal: new AbortController().signal,
      principalId: "user",
    }),
  ).rejects.toMatchObject({ details: { status: 401 } });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("retries a read's 401 once when the same account refreshes during the request", async () => {
  let finishRequest!: (response: Response) => void;
  const inFlight = new Promise<Response>((resolve) => {
    finishRequest = resolve;
  });
  const refreshedSession = {
    accessToken: "refreshed-token",
    user: { id: "user" },
  };
  getSession.mockResolvedValue(refreshedSession);
  const fetch = vi
    .fn()
    .mockReturnValueOnce(inFlight)
    .mockResolvedValueOnce(json({ id: "ds" }));
  vi.stubGlobal("fetch", fetch);
  const { result, rerender } = renderHook(() => useApi());
  const pending = result.current.getDatasetById("ds", ["id"], {
    principalId: "user",
  });

  useSession.mockReturnValue({
    status: "authenticated",
    data: refreshedSession,
  });
  rerender();
  finishRequest(new Response(null, { status: 401 }));

  await expect(pending).resolves.toEqual({ id: "ds" });
  expect(getSession).not.toHaveBeenCalled();
  expect(
    fetch.mock.calls.map(([, init]) =>
      new Headers(init.headers).get("Authorization"),
    ),
  ).toEqual(["Bearer test-token", "Bearer refreshed-token"]);
});

it("does not retry an aborted read after the session refresh", async () => {
  let resolve!: (value: unknown) => void;
  getSession.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useApi());
  const controller = new AbortController();
  const pending = result.current.getDatasetById("ds", ["id"], {
    signal: controller.signal,
    principalId: "user",
  });
  const rejected = expect(pending).rejects.toMatchObject({
    name: "AbortError",
  });
  await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
  controller.abort();
  resolve({ accessToken: "refreshed-token", user: { id: "user" } });
  await rejected;
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("rejects a failed read with the Gateway's error and its status", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify(
            commonErrorBody({ causes: [upstreamErrorCause(500)] }),
          ),
          { status: 424, headers: { "Content-Type": "application/json" } },
        ),
      ),
  );
  const { result } = renderHook(() => useApi());

  const failure = await result.current.getDatasetById("ds").catch((e) => e);

  expect(failure).toBeInstanceOf(GatewayError);
  expect(failure).toMatchObject({
    details: { status: 424 },
    correlationId: CORRELATION_ID,
  });
});
