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
  /** False for pinned datasets and reopened conversations (D4). */
  enabled: boolean;
  /** Receives the datasets Chat keeps; `[]` when the hand-over is undone. */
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
  /** True from arrival until the Gateway has answered the lookup. */
  isLoading: boolean;
}

/**
 * A selection handed over from a dataset list (`?datasets=` / `?selection=`).
 * It is selected only after the Gateway confirms which of the datasets the
 * user may search, so IDs never flash in the panel and then disappear (D5).
 */
export function useHandedOverSelection(
  searchParams: SearchParamsLike | null | undefined,
  { enabled, onSelect }: Options,
): HandedOverSelection {
  const api = useApi();
  // useApi returns a new object on every render; keep the latest without
  // making it an effect dependency.
  const apiRef = useRef(api);
  apiRef.current = api;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  // A long list stored in this tab is read only for the principal who chose
  // it. While the session is renewed the principal is briefly unknown; the
  // list keeps its key then, so edits made in the panel survive. Once another
  // principal is known it reads nothing.
  const lastKeyRef = useRef("");
  const principalUnknown =
    api.sessionPrincipalId === null && Boolean(searchParams?.get("selection"));
  const key = !enabled
    ? ""
    : principalUnknown
      ? lastKeyRef.current
      : readChatSelection(searchParams, api.sessionPrincipalId).join(",");
  lastKeyRef.current = key;
  // The answer for one hand-over; an answer for another key is never shown.
  const [result, setResult] = useState<LookupResult>();
  // The hand-over whose lookup has answered. It is not looked up again when
  // only the session token comes back, which would undo edits made in the
  // panel since.
  const answeredKeyRef = useRef("");

  useEffect(() => {
    if (key === answeredKeyRef.current) return;
    // Another hand-over is not kept: undone on plain `/chat` (a sidebar "new
    // chat" may reuse the mounted page), cleared while this one is looked up.
    onSelectRef.current([]);
    answeredKeyRef.current = "";
    setResult(undefined);
    if (!key || !api.hasToken) return;
    const ids = key.split(",");
    let cancelled = false;
    // Decided only once the user's global permissions have answered too, so
    // a dataset searchable through them is not dropped while they load (D9).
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
        // resolveHandover keeps the handed-over order, not the Gateway's.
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
