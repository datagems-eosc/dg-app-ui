import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockUseSession = vi.fn();

vi.mock("next-auth/react", () => ({
  useSession: () => mockUseSession(),
  getSession: vi.fn(),
}));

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

describe("useApi().getUserFavorites", () => {
  it("asks for the caller's search grant on each favourite dataset, and only that grant", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL) =>
        new Response(JSON.stringify([]), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useApi());

    await result.current.getUserFavorites();

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    const fields = url.searchParams.getAll("f");
    // A bare `dataset.permissions` names no permission, so the Gateway
    // returns none and every Select for chat would stay disabled.
    expect(fields).toContain("dataset.permissions.searchDataset");
    expect(fields.filter((f) => f.startsWith("dataset.permissions"))).toEqual([
      "dataset.permissions.searchDataset",
    ]);
  });
});
