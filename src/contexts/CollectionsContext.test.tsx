import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { gatewayErrorFromResponse } from "@/lib/gatewayError";
import {
  CORRELATION_ID,
  commonErrorBody,
  upstreamErrorCause,
} from "@/lib/gatewayError.fixtures";
import { CollectionsProvider, useCollections } from "./CollectionsContext";

const api = {
  hasToken: true,
  sessionPrincipalId: "user-a" as string | null,
  queryCollections: vi.fn(),
  queryUserCollections: vi.fn(),
};

let pathname = "/browse";
let currentApi = api;

// useApi returns a new object on every render, as the real hook does.
vi.mock("@/hooks/useApi", () => ({ useApi: () => ({ ...currentApi }) }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("@/lib/logger", () => ({
  default: { debug: vi.fn() },
  logApiError: vi.fn(),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <CollectionsProvider>{children}</CollectionsProvider>
);

const renderCollections = () => renderHook(() => useCollections(), { wrapper });

const settled = (state: ReturnType<typeof useCollections>) =>
  !state.isLoadingApiCollections && !state.isLoadingExtraCollections;

describe("CollectionsProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pathname = "/browse";
    currentApi = api;
    api.hasToken = true;
    api.sessionPrincipalId = "user-a";
    api.queryCollections.mockResolvedValue({ items: [{ id: "lang" }] });
    api.queryUserCollections.mockResolvedValue({ items: [{ id: "mine" }] });
  });

  it("loads both collection lists once", async () => {
    const { result } = renderCollections();
    await waitFor(() => expect(settled(result.current)).toBe(true));

    expect(result.current.apiCollections).toEqual([{ id: "lang" }]);
    expect(result.current.extraCollections).toEqual([{ id: "mine" }]);
    expect(result.current.apiCollectionsError).toBeNull();
    expect(api.queryCollections).toHaveBeenCalledTimes(1);
    expect(api.queryUserCollections).toHaveBeenCalledTimes(1);
  });

  it("uses the current API when a retained refresh action runs", async () => {
    const { result, rerender } = renderCollections();
    await waitFor(() => expect(settled(result.current)).toBe(true));
    const refresh = result.current.refreshAllCollections;

    currentApi = {
      hasToken: true,
      sessionPrincipalId: "user-a",
      queryCollections: vi
        .fn()
        .mockResolvedValue({ items: [{ id: "updated" }] }),
      queryUserCollections: vi
        .fn()
        .mockResolvedValue({ items: [{ id: "updated-mine" }] }),
    };
    rerender();
    expect(settled(result.current)).toBe(true);
    expect(result.current.apiCollections).toEqual([{ id: "lang" }]);
    expect(currentApi.queryCollections).not.toHaveBeenCalled();
    expect(currentApi.queryUserCollections).not.toHaveBeenCalled();

    await act(refresh);
    expect(result.current.apiCollections).toEqual([{ id: "updated" }]);
    expect(result.current.extraCollections).toEqual([{ id: "updated-mine" }]);
  });

  it("clears old collection metadata and ignores a late refresh after an account switch", async () => {
    const { result, rerender } = renderCollections();
    await waitFor(() => expect(settled(result.current)).toBe(true));

    let resolveOldRefresh: (value: unknown) => void = () => {};
    api.queryUserCollections.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOldRefresh = resolve;
      }),
    );
    let oldRefresh: Promise<void> = Promise.resolve();
    act(() => {
      oldRefresh = result.current.refreshExtraCollections();
    });

    let resolveNewRead: (value: unknown) => void = () => {};
    currentApi = {
      hasToken: true,
      sessionPrincipalId: "user-b",
      queryCollections: vi
        .fn()
        .mockResolvedValue({ items: [{ id: "new-built-in" }] }),
      queryUserCollections: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveNewRead = resolve;
          }),
      ),
    };
    rerender();
    expect(result.current.extraCollections).toEqual([]);
    expect(result.current.isLoadingExtraCollections).toBe(true);

    await act(async () => resolveNewRead({ items: [{ id: "new-private" }] }));
    await act(async () => {
      resolveOldRefresh({ items: [{ id: "old-private" }] });
      await oldRefresh;
    });
    expect(result.current.collections).toEqual([
      { id: "new-built-in" },
      { id: "new-private" },
    ]);
  });

  it("says which collection list failed to load", async () => {
    api.queryCollections.mockRejectedValueOnce(new Error("down"));

    const { result } = renderCollections();
    await waitFor(() => expect(settled(result.current)).toBe(true));

    expect(result.current.apiCollectionsError).toEqual({
      text: "Failed to fetch collections",
    });
    expect(result.current.apiCollections).toEqual([]);
    expect(result.current.extraCollections).toEqual([{ id: "mine" }]);
  });

  it("asks again for the built-in list that failed when the page changes", async () => {
    api.queryCollections.mockRejectedValueOnce(new Error("down"));
    const { result, rerender } = renderCollections();
    await waitFor(() => expect(settled(result.current)).toBe(true));

    pathname = "/use-case/math/datasets";
    rerender();

    await waitFor(() =>
      expect(result.current.apiCollections).toEqual([{ id: "lang" }]),
    );
    expect(result.current.apiCollectionsError).toBeNull();
    expect(api.queryCollections).toHaveBeenCalledTimes(2);
    expect(api.queryUserCollections).toHaveBeenCalledTimes(1);
  });

  it("asks again for the user's list that failed when the page changes", async () => {
    api.queryUserCollections.mockRejectedValueOnce(new Error("down"));
    const { result, rerender } = renderCollections();
    await waitFor(() => expect(settled(result.current)).toBe(true));

    pathname = "/collections/favorites";
    rerender();

    await waitFor(() =>
      expect(result.current.extraCollections).toEqual([{ id: "mine" }]),
    );
    expect(api.queryUserCollections).toHaveBeenCalledTimes(2);
    expect(api.queryCollections).toHaveBeenCalledTimes(1);
  });

  it("asks for nothing on a page change when both lists loaded", async () => {
    const { result, rerender } = renderCollections();
    await waitFor(() => expect(settled(result.current)).toBe(true));

    pathname = "/chat";
    rerender();
    await act(async () => {});

    expect(api.queryCollections).toHaveBeenCalledTimes(1);
    expect(api.queryUserCollections).toHaveBeenCalledTimes(1);
  });

  it("asks once per page change while the list keeps failing", async () => {
    api.queryCollections.mockRejectedValue(new Error("down"));
    const { result, rerender } = renderCollections();
    await waitFor(() => expect(settled(result.current)).toBe(true));

    pathname = "/chat";
    rerender();
    await waitFor(() => expect(api.queryCollections).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(settled(result.current)).toBe(true));
    await act(async () => {});

    expect(api.queryCollections).toHaveBeenCalledTimes(2);
    expect(result.current.apiCollectionsError).not.toBeNull();
  });

  it("keeps the Gateway's reference of a failed built-in list", async () => {
    api.queryCollections.mockRejectedValueOnce(
      gatewayErrorFromResponse(
        424,
        commonErrorBody({ causes: [upstreamErrorCause(500)] }),
      ),
    );

    const { result } = renderCollections();
    await waitFor(() => expect(settled(result.current)).toBe(true));

    expect(result.current.apiCollectionsError).toEqual({
      text: "Failed to fetch collections",
      reference: CORRELATION_ID,
    });
  });
});
