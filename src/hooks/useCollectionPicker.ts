"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";

import { allowsCollection, listCollections } from "@/lib/collections";
import type { ApiCollection } from "@/types/collection";

type Status = "idle" | "loading" | "ready" | "error";
interface PickerState {
  owner: string;
  status: Status;
  items: ApiCollection[];
  failure?: unknown;
}

export function useCollectionPicker({
  enabled,
  scopeKey,
}: {
  enabled: boolean;
  scopeKey: string;
}) {
  const api = useApi();
  const queryRef = useRef(api.queryUserCollections);
  useEffect(() => {
    queryRef.current = api.queryUserCollections;
  }, [api.queryUserCollections]);
  const principal =
    enabled && api.hasToken ? api.datasetPermissions.scope : null;
  const owner =
    enabled && api.hasToken && principal
      ? JSON.stringify([
          principal.gatewayOrigin,
          principal.principalId,
          scopeKey,
        ])
      : "";
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PickerState>({
    owner: "",
    status: "idle",
    items: [],
  });
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    if (!owner) {
      setState({ owner: "", status: "idle", items: [] });
      return;
    }
    let cancelled = false;
    setState({ owner, status: "loading", items: [] });
    async function load() {
      try {
        const rows = await listCollections(
          queryRef.current,
          { kind: "picker" },
          () => !cancelled,
        );
        const items = rows.filter((c) => allowsCollection(c, "EditCollection"));
        if (!cancelled) setState({ owner, status: "ready", items });
      } catch (failure) {
        if (!cancelled)
          setState({ owner, status: "error", items: [], failure });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [owner, attempt]);
  return {
    ...(state.owner === owner && owner
      ? state
      : {
          owner,
          status: owner ? ("loading" as const) : ("idle" as const),
          items: [],
        }),
    retry,
  };
}
