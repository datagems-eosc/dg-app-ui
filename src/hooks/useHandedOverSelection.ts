"use client";

import { useEffect, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { loadGlobalPermissions } from "@/lib/chatSelection/globalPermissions";
import {
  readChatSelection,
  type SearchParamsLike,
} from "@/lib/chatSelection/handover";
import {
  droppedDatasetsNotice,
  HANDOVER_DATASET_FIELDS,
  HANDOVER_FAILED_NOTICE,
  type HandoverDataset,
  resolveHandover,
} from "@/lib/chatSelection/resolve";
import { queryDatasetsByIds } from "@/lib/datasetLookup";
import { GatewayError, withReference } from "@/lib/gatewayError";
import { logWarn } from "@/lib/logger";

interface Options {
  enabled: boolean;
  /** The current selection: an address that already carries it is kept. */
  selected: readonly string[];
  onSelect: (ids: string[]) => void;
}

interface LookupResult {
  key: string;
  names: Record<string, string>;
  notice?: string;
}

export interface HandedOverSelection {
  names: Record<string, string>;
  notice?: string;
  isLoading: boolean;
}

export function useHandedOverSelection(
  searchParams: SearchParamsLike | null | undefined,
  { enabled, selected, onSelect }: Options,
): HandedOverSelection {
  const api = useApi();
  const apiRef = useRef(api);
  apiRef.current = api;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const lastKeyRef = useRef("");
  const principalUnknown =
    api.sessionPrincipalId === null && Boolean(searchParams?.get("selection"));
  const key = !enabled
    ? ""
    : principalUnknown
      ? lastKeyRef.current
      : readChatSelection(searchParams, api.sessionPrincipalId).join(",");
  lastKeyRef.current = key;
  const [result, setResult] = useState<LookupResult>();
  const answeredKeyRef = useRef("");

  useEffect(() => {
    if (key === answeredKeyRef.current) return;
    if (key !== "" && key === selectedRef.current.join(",")) {
      // Chat wrote its own change to the address: nothing to look up.
      answeredKeyRef.current = key;
      setResult((previous) => ({ key, names: previous?.names ?? {} }));
      return;
    }
    onSelectRef.current([]);
    answeredKeyRef.current = "";
    setResult(undefined);
    if (!key || !api.hasToken) return;
    const ids = key.split(",");
    let cancelled = false;
    Promise.all([
      queryDatasetsByIds<HandoverDataset>(
        apiRef.current,
        ids,
        HANDOVER_DATASET_FIELDS,
      ),
      loadGlobalPermissions(apiRef.current, apiRef.current.sessionPrincipalId),
    ])
      .then(([items, globalPermissions]) => {
        if (cancelled) return;
        const resolved = resolveHandover(ids, items, globalPermissions);
        answeredKeyRef.current = key;
        setResult({
          key,
          names: resolved.names,
          notice:
            resolved.dropped > 0
              ? droppedDatasetsNotice(resolved.dropped)
              : undefined,
        });
        onSelectRef.current(resolved.ids);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        logWarn("Handed-over datasets could not be loaded", {
          count: ids.length,
        });
        answeredKeyRef.current = key;
        setResult({
          key,
          names: {},
          notice: withReference(
            HANDOVER_FAILED_NOTICE,
            err instanceof GatewayError ? err.correlationId : null,
          ),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [key, api.hasToken]);

  const current = result?.key === key ? result : undefined;
  return {
    names: current?.names ?? {},
    notice: current?.notice,
    isLoading: key !== "" && !current,
  };
}
