import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayError } from "@/lib/gatewayError";

const mockUseSession = vi.fn();

vi.mock("next-auth/react", () => ({
  useSession: () => mockUseSession(),
  getSession: vi.fn(),
}));

import { useApi } from "./useApi";

const API_BASE = "https://gateway.test";

beforeEach(() => {
  vi.clearAllMocks();
  window.__env = { ...window.__env, DATAGEMS_API_BASE_URL: API_BASE };
  mockUseSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "test-token", user: { id: "test-user" } },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getPrincipalPermissions", () => {
  it("asks /principal/me for the permissions only and returns them", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          permissions: ["SearchDataset", "CreateCollection"],
          deferredPermissions: ["BrowseDataset"],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApi());

    await expect(result.current.getPrincipalPermissions()).resolves.toEqual([
      "SearchDataset",
      "CreateCollection",
    ]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe(
      `${API_BASE}/gw/api/principal/me?f=permissions`,
    );
  });

  it.each([
    ["no permissions field", {}],
    ["a non-list", { permissions: "SearchDataset" }],
  ])("returns no permissions for %s", async (_label, body) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify(body))),
    );
    const { result } = renderHook(() => useApi());
    await expect(result.current.getPrincipalPermissions()).resolves.toEqual([]);
  });

  it("keeps only text entries", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ permissions: ["SearchDataset", 3] })),
        ),
    );
    const { result } = renderHook(() => useApi());
    await expect(result.current.getPrincipalPermissions()).resolves.toEqual([
      "SearchDataset",
    ]);
  });

  it("fails with a Gateway error when the request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("nope", { status: 500 })),
    );
    const { result } = renderHook(() => useApi());
    await expect(result.current.getPrincipalPermissions()).rejects.toThrow(
      GatewayError,
    );
  });
});
