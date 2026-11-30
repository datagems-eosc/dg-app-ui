import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const getSession = vi.hoisted(() => vi.fn());
const useSession = vi.hoisted(() => vi.fn());

vi.mock("next-auth/react", () => ({
  useSession,
  getSession,
}));

import { useApi } from "./useApi";

/**
 * The dataset details read goes through the same principal-checked 401 policy
 * as the original-file download (`useApi.download.test.tsx`).
 */
beforeEach(() => {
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
  ).rejects.toMatchObject({ status: 401 });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("refreshes and retries once for the same principal", async () => {
  getSession.mockResolvedValue({
    accessToken: "refreshed-token",
    user: { id: "user" },
  });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(json({ id: "ds" }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useApi());
  await expect(
    result.current.getDatasetById("ds", ["id"], { principalId: "user" }),
  ).resolves.toEqual({ id: "ds" });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(
    new Headers((fetch.mock.calls[1][1] as RequestInit).headers).get(
      "Authorization",
    ),
  ).toBe("Bearer refreshed-token");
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
