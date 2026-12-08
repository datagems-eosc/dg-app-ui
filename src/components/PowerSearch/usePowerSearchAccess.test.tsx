import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  AccessAnswer,
  PowerSearchGateway,
} from "@/lib/powerSearch/gateway";
import { usePowerSearchAccess } from "./usePowerSearchAccess";

const gatewayWith = (
  global: AccessAnswer,
  datasets: Record<string, AccessAnswer>,
) =>
  ({
    readGlobalAccess: vi.fn(async () => global),
    readDatasetAccess: vi.fn(async (id: string) => datasets[id] ?? "unknown"),
  }) as unknown as PowerSearchGateway;

const settle = async (gateway: PowerSearchGateway, ids: string[]) => {
  const { result } = renderHook(() => usePowerSearchAccess(gateway, ids));
  expect(result.current.access).toEqual({ status: "checking" });
  await waitFor(() =>
    expect(result.current.access.status).not.toBe("checking"),
  );
  return result.current.access;
};

describe("usePowerSearchAccess", () => {
  it("grants a global holder without reading each dataset", async () => {
    const gateway = gatewayWith("granted", {});
    await expect(settle(gateway, ["d1"])).resolves.toEqual({
      status: "granted",
      scope: "global",
    });
    expect(gateway.readDatasetAccess).not.toHaveBeenCalled();
  });

  it("grants only when every selected dataset carries the permission", async () => {
    await expect(
      settle(gatewayWith("not-granted", { d1: "granted", d2: "granted" }), [
        "d1",
        "d2",
      ]),
    ).resolves.toEqual({ status: "granted", scope: "datasets" });
    await expect(
      settle(gatewayWith("not-granted", { d1: "granted", d2: "not-granted" }), [
        "d1",
        "d2",
      ]),
    ).resolves.toEqual({ status: "denied", reason: "not-granted" });
  });

  it("fails closed, and says so, when an answer cannot be read", async () => {
    await expect(
      settle(gatewayWith("unknown", { d1: "granted", d2: "unknown" }), [
        "d1",
        "d2",
      ]),
    ).resolves.toEqual({ status: "denied", reason: "unreadable" });
  });

  it("keeps the permission apart from having datasets to query", async () => {
    await expect(settle(gatewayWith("granted", {}), [])).resolves.toEqual({
      status: "granted",
      scope: "global",
    });
    await expect(settle(gatewayWith("not-granted", {}), [])).resolves.toEqual({
      status: "denied",
      reason: "no-datasets",
    });
  });

  it("never reports the previous selection's answer for a new selection", async () => {
    const gateway = gatewayWith("not-granted", {
      d1: "granted",
      d2: "not-granted",
    });
    const { result, rerender } = renderHook(
      ({ ids }) => usePowerSearchAccess(gateway, ids),
      { initialProps: { ids: ["d1"] } },
    );
    await waitFor(() => expect(result.current.access.status).toBe("granted"));

    rerender({ ids: ["d1", "d2"] });
    expect(result.current.access).toEqual({ status: "checking" });
    await waitFor(() =>
      expect(result.current.access).toEqual({
        status: "denied",
        reason: "not-granted",
      }),
    );
  });

  it("does not reuse a grant from a previous Gateway binding", async () => {
    const first = gatewayWith("granted", {});
    const second = gatewayWith("not-granted", { d1: "not-granted" });
    const { result, rerender } = renderHook(
      ({ gateway }) => usePowerSearchAccess(gateway, ["d1"]),
      { initialProps: { gateway: first } },
    );
    await waitFor(() => expect(result.current.access.status).toBe("granted"));
    rerender({ gateway: second });
    expect(result.current.access.status).toBe("checking");
    await waitFor(() => expect(result.current.access.status).toBe("denied"));
  });

  it("ignores a late answer for a selection that changed", async () => {
    let releaseFirst: (answer: AccessAnswer) => void = () => {};
    const gateway = {
      readGlobalAccess: vi.fn(async () => "not-granted" as const),
      readDatasetAccess: vi.fn((id: string) =>
        id === "slow"
          ? new Promise<AccessAnswer>((resolve) => {
              releaseFirst = resolve;
            })
          : Promise.resolve("not-granted" as const),
      ),
    } as unknown as PowerSearchGateway;
    const { result, rerender } = renderHook(
      ({ ids }) => usePowerSearchAccess(gateway, ids),
      { initialProps: { ids: ["slow"] } },
    );
    await waitFor(() => expect(gateway.readDatasetAccess).toHaveBeenCalled());
    rerender({ ids: ["fast"] });
    await waitFor(() => expect(result.current.access.status).toBe("denied"));
    await act(async () => releaseFirst("granted"));
    expect(result.current.access).toEqual({
      status: "denied",
      reason: "not-granted",
    });
  });

  it("reads again on request, so a lost grant takes effect", async () => {
    const answers: AccessAnswer[] = ["granted", "not-granted"];
    const gateway = {
      readGlobalAccess: vi.fn(async () => "not-granted" as const),
      readDatasetAccess: vi.fn(async () => answers.shift() ?? "unknown"),
    } as unknown as PowerSearchGateway;
    const { result } = renderHook(() => usePowerSearchAccess(gateway, ["d1"]));
    await waitFor(() => expect(result.current.access.status).toBe("granted"));

    act(() => result.current.recheck());
    expect(result.current.access).toEqual({ status: "checking" });
    await waitFor(() =>
      expect(result.current.access).toEqual({
        status: "denied",
        reason: "not-granted",
      }),
    );
  });

  it("stops at the first dataset without the grant and cancels the other reads", async () => {
    const signals: AbortSignal[] = [];
    const gateway = {
      readGlobalAccess: vi.fn(async () => "not-granted" as const),
      readDatasetAccess: vi.fn((id: string, signal: AbortSignal) => {
        signals.push(signal);
        return id === "d1"
          ? Promise.resolve("not-granted" as const)
          : new Promise<AccessAnswer>(() => {});
      }),
    } as unknown as PowerSearchGateway;
    const { result } = renderHook(() =>
      usePowerSearchAccess(gateway, ["d1", "d2", "d3"]),
    );
    await waitFor(() =>
      expect(result.current.access).toEqual({
        status: "denied",
        reason: "not-granted",
      }),
    );
    expect(signals).toHaveLength(3);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });
});
