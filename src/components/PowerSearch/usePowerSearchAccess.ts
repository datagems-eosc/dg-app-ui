"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  AccessAnswer,
  PowerSearchGateway,
} from "@/lib/powerSearch/gateway";

export type PowerSearchAccess =
  | { status: "checking" }
  | { status: "granted"; scope: "global" | "datasets" }
  | {
      status: "denied";
      /**
       * `no-datasets`: no global grant and nothing selected, so there is no
       * dataset grant to read.
       */
      reason: "not-granted" | "unreadable" | "no-datasets";
    };

const CHECKING: PowerSearchAccess = { status: "checking" };

async function readAccess(
  gateway: PowerSearchGateway,
  ids: string[],
  signal: AbortSignal,
): Promise<PowerSearchAccess> {
  const global = await gateway.readGlobalAccess(signal);
  if (global === "granted") {
    return { status: "granted", scope: "global" };
  }
  if (ids.length === 0) {
    return {
      status: "denied",
      reason: global === "unknown" ? "unreadable" : "no-datasets",
    };
  }
  const reads = new AbortController();
  const stop = () => reads.abort();
  signal.addEventListener("abort", stop);
  try {
    const first = await new Promise<AccessAnswer>((resolve, reject) => {
      let granted = 0;
      for (const id of ids) {
        gateway.readDatasetAccess(id, reads.signal).then((answer) => {
          if (answer !== "granted") resolve(answer);
          else if ((granted += 1) === ids.length) resolve("granted");
        }, reject);
      }
    });
    if (first === "granted") return { status: "granted", scope: "datasets" };
    return {
      status: "denied",
      reason:
        global === "unknown" || first === "unknown"
          ? "unreadable"
          : "not-granted",
    };
  } finally {
    stop();
    signal.removeEventListener("abort", stop);
  }
}

/**
 * `PowerSearchDataset` globally (`principal/me`, covers a global admin) or on
 * every selected dataset (the dataset projection; it may be null for an
 * admin). Anything not read as granted is denied, and the first such
 * dataset ends the check. An answer is only reported
 * for the selection and request it was read for; until then it is checking.
 */
export function usePowerSearchAccess(
  gateway: PowerSearchGateway,
  datasetIds: readonly string[],
  { enabled = true }: { enabled?: boolean } = {},
): { access: PowerSearchAccess; recheck: () => void } {
  const key = datasetIds.join(",");
  const [request, setRequest] = useState(0);
  const [answer, setAnswer] = useState<{
    key: string;
    gateway: PowerSearchGateway;
    request: number;
    access: PowerSearchAccess;
  } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const ids = key === "" ? [] : key.split(",");
    const controller = new AbortController();
    const settle = (access: PowerSearchAccess) => {
      if (!controller.signal.aborted)
        setAnswer({ key, gateway, request, access });
    };
    readAccess(gateway, ids, controller.signal)
      .then(settle)
      .catch(() => settle({ status: "denied", reason: "unreadable" }));
    return () => controller.abort();
  }, [enabled, gateway, key, request]);

  const recheck = useCallback(() => setRequest((count) => count + 1), []);
  const access =
    enabled &&
    answer !== null &&
    answer.gateway === gateway &&
    answer.key === key &&
    answer.request === request
      ? answer.access
      : CHECKING;
  return { access, recheck };
}
