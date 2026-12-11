import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetGlobalPermissions } from "@/lib/chatSelection/globalPermissions";

const getPrincipalPermissions = vi.fn();
const apiState = { sessionPrincipalId: "user-1" as string | null };

vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
    sessionPrincipalId: apiState.sessionPrincipalId,
    getPrincipalPermissions,
  }),
}));

import { useGlobalPermissions } from "./useGlobalPermissions";

beforeEach(() => {
  forgetGlobalPermissions();
  getPrincipalPermissions.mockReset();
  apiState.sessionPrincipalId = "user-1";
});

describe("useGlobalPermissions", () => {
  it("is unsettled until the Gateway answers, then holds the permissions", async () => {
    getPrincipalPermissions.mockResolvedValue(["SearchDataset"]);
    const { result } = renderHook(() => useGlobalPermissions());

    expect(result.current.settled).toBe(false);
    expect(result.current.permissions).toBeUndefined();
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.permissions).toEqual(["SearchDataset"]);
  });

  it("settles to null when the request fails", async () => {
    getPrincipalPermissions.mockRejectedValue(new Error("down"));
    const { result } = renderHook(() => useGlobalPermissions());
    await waitFor(() => expect(result.current.settled).toBe(true));
    expect(result.current.permissions).toBeNull();
  });

  it("shares one request between components", async () => {
    getPrincipalPermissions.mockResolvedValue(["SearchDataset"]);
    const first = renderHook(() => useGlobalPermissions());
    const second = renderHook(() => useGlobalPermissions());
    await waitFor(() => expect(second.result.current.settled).toBe(true));
    await waitFor(() => expect(first.result.current.settled).toBe(true));
    expect(getPrincipalPermissions).toHaveBeenCalledOnce();
  });
});
