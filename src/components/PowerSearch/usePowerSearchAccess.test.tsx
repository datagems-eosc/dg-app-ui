import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  AccessAnswer,
  PowerSearchGateway,
} from "@/lib/powerSearch/gateway";
import {
  type PowerSearchAccess,
  usePowerSearchAccess,
} from "./usePowerSearchAccess";

const gatewayMethods = {
  readTables: vi.fn(),
  evaluate: vi.fn(),
  preview: vi.fn(),
  download: vi.fn(),
} satisfies Omit<PowerSearchGateway, "readGlobalAccess" | "readDatasetAccess">;

const gatewayWith = (
  global: AccessAnswer,
  datasets: Partial<Record<string, AccessAnswer>>,
) =>
  ({
    ...gatewayMethods,
    readGlobalAccess: vi.fn(async () => global),
    readDatasetAccess: vi.fn(async (id: string) => datasets[id] ?? "unknown"),
  }) satisfies PowerSearchGateway;

const settle = async (gateway: PowerSearchGateway, ids: string[]) => {
  const { result } = renderHook(() => usePowerSearchAccess(gateway, ids));
  expect(result.current.access).toEqual({ status: "checking" });
  await waitFor(() =>
    expect(result.current.access.status).not.toBe("checking"),
  );
  return result.current.access;
};

describe("usePowerSearchAccess", () => {
  it.each([
    [
      "uses the global grant with no selection",
      "granted",
      {},
      { status: "granted", scope: "global" },
    ],
    [
      "uses the global grant despite a dataset denial",
      "granted",
      { d1: "not-granted" },
      { status: "granted", scope: "global" },
    ],
    [
      "grants access when every selected dataset grants it",
      "not-granted",
      { d1: "granted", d2: "granted" },
      { status: "granted", scope: "datasets" },
    ],
    [
      "denies access when a selected dataset lacks the grant",
      "not-granted",
      { d1: "granted", d2: "not-granted" },
      { status: "denied", reason: "not-granted" },
    ],
    [
      "reports an unreadable dataset grant",
      "not-granted",
      { d1: "granted", d2: "unknown" },
      { status: "denied", reason: "unreadable" },
    ],
    [
      "reports an unreadable global grant with no selection",
      "unknown",
      {},
      { status: "denied", reason: "unreadable" },
    ],
    [
      "reports an unreadable global grant despite a dataset denial",
      "unknown",
      { d1: "not-granted" },
      { status: "denied", reason: "unreadable" },
    ],
    [
      "uses the dataset grant when global access is unreadable",
      "unknown",
      { d1: "granted" },
      { status: "granted", scope: "datasets" },
    ],
    [
      "requires a selection without a global grant",
      "not-granted",
      {},
      { status: "denied", reason: "no-datasets" },
    ],
  ] satisfies [
    string,
    AccessAnswer,
    Partial<Record<string, AccessAnswer>>,
    PowerSearchAccess,
  ][])("%s", async (_name, global, datasets, expected) => {
    await expect(
      settle(gatewayWith(global, datasets), Object.keys(datasets)),
    ).resolves.toEqual(expected);
  });

  it.each(["selection", "Gateway binding"])(
    "clears a granted answer when the %s changes",
    async (change) => {
      const first = gatewayWith("not-granted", {
        d1: "granted",
        d2: "not-granted",
      });
      const { result, rerender } = renderHook(
        ({ gateway, ids }) => usePowerSearchAccess(gateway, ids),
        { initialProps: { gateway: first, ids: ["d1"] } },
      );
      await waitFor(() => expect(result.current.access.status).toBe("granted"));

      rerender(
        change === "selection"
          ? { gateway: first, ids: ["d1", "d2"] }
          : {
              gateway: gatewayWith("not-granted", { d1: "not-granted" }),
              ids: ["d1"],
            },
      );
      expect(result.current.access.status).toBe("checking");
      await waitFor(() =>
        expect(result.current.access).toEqual({
          status: "denied",
          reason: "not-granted",
        }),
      );
    },
  );

  it("checks again and hides the previous grant while the request is pending", async () => {
    let finishRecheck: (answer: AccessAnswer) => void = () => {};
    const gateway = {
      ...gatewayWith("granted", {}),
      readGlobalAccess: vi
        .fn<PowerSearchGateway["readGlobalAccess"]>()
        .mockResolvedValueOnce("granted")
        .mockImplementationOnce(
          () =>
            new Promise<AccessAnswer>((resolve) => {
              finishRecheck = resolve;
            }),
        ),
    } satisfies PowerSearchGateway;
    const { result } = renderHook(() => usePowerSearchAccess(gateway, []));
    await waitFor(() =>
      expect(result.current.access).toEqual({
        status: "granted",
        scope: "global",
      }),
    );

    act(() => result.current.recheck());
    expect(result.current.access.status).toBe("checking");
    expect(gateway.readGlobalAccess).toHaveBeenCalledTimes(2);

    await act(async () => finishRecheck("not-granted"));
    expect(result.current.access).toEqual({
      status: "denied",
      reason: "no-datasets",
    });
  });

  it("ignores a late answer for a selection that changed", async () => {
    let releaseFirst: (answer: AccessAnswer) => void = () => {};
    const gateway = {
      ...gatewayMethods,
      readGlobalAccess: vi.fn(async () => "not-granted" as const),
      readDatasetAccess: vi.fn((id: string) =>
        id === "slow"
          ? new Promise<AccessAnswer>((resolve) => {
              releaseFirst = resolve;
            })
          : Promise.resolve("not-granted" as const),
      ),
    } satisfies PowerSearchGateway;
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

  it("stops at the first dataset without the grant and cancels the other reads", async () => {
    const signals: AbortSignal[] = [];
    const gateway = {
      ...gatewayMethods,
      readGlobalAccess: vi.fn(async () => "not-granted" as const),
      readDatasetAccess: vi.fn((id: string, signal: AbortSignal) => {
        signals.push(signal);
        return id === "d1"
          ? Promise.resolve("not-granted" as const)
          : new Promise<AccessAnswer>(() => {});
      }),
    } satisfies PowerSearchGateway;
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
