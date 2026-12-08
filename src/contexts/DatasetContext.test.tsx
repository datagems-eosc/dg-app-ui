import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DatasetProvider, useDataset } from "./DatasetContext";

const useSession = vi.hoisted(() => vi.fn());
vi.mock("next-auth/react", () => ({ useSession, getSession: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

it("keeps favorites loaded and visible during a same-account token refresh", async () => {
  useSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "first", user: { id: "user" } },
  });
  window.__env = {
    ...window.__env,
    DATAGEMS_API_BASE_URL: "https://gateway.test",
  };
  const fetch = vi
    .fn()
    .mockImplementationOnce(async () =>
      Response.json([
        { id: "favorite-1", dataset: { id: "ds-1", name: "Weather" } },
      ]),
    )
    .mockImplementation(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetch);
  const { result, rerender } = renderHook(() => useDataset(), {
    wrapper: DatasetProvider,
  });
  await waitFor(() => expect(result.current.isFavoritesLoading).toBe(false));
  expect(result.current.favoriteDatasets.map(({ title }) => title)).toEqual([
    "Weather",
  ]);

  useSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "next", user: { id: "user" } },
  });
  rerender();

  expect(result.current.isFavoritesLoading).toBe(false);
  expect(result.current.favorites).toEqual(["ds-1"]);
  expect(fetch).toHaveBeenCalledTimes(1);
});
