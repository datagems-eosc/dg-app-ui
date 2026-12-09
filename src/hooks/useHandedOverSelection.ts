"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { APP_ROUTES } from "@/config/appUrls";
import { useApi } from "@/hooks/useApi";
import { loadGlobalPermissions } from "@/lib/chatSelection/globalPermissions";
import {
  handoverQuery,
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
import { getNavigationUrl } from "@/lib/utils";

interface Options {
  enabled: boolean;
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
  follow: (ids: readonly string[]) => void;
}

export function useHandedOverSelection(
  searchParams: SearchParamsLike | null | undefined,
  { enabled, onSelect }: Options,
): HandedOverSelection {
  const api = useApi();
  const router = useRouter();
  const pathname = usePathname();
  const apiRef = useRef(api);
  apiRef.current = api;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const addressRef = useRef({ searchParams, pathname, enabled });
  addressRef.current = { searchParams, pathname, enabled };
  const writtenKeysRef = useRef<string[]>([]);
  const mountedRef = useRef(true);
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
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const follow = useCallback(
    (ids: readonly string[]) => {
      const {
        searchParams: current,
        pathname: path,
        enabled: on,
      } = addressRef.current;
      if (!mountedRef.current || !on) return;
      if (!current?.get("datasets") && !current?.get("selection")) return;
      const principalId = apiRef.current.sessionPrincipalId;
      const query = handoverQuery(
        new URLSearchParams(current.toString()),
        ids,
        principalId,
      );
      const written = readChatSelection(
        new URLSearchParams(query),
        principalId,
      ).join(",");
      if (written !== answeredKeyRef.current) {
        writtenKeysRef.current.push(written);
      }
      setResult((previous) =>
        previous ? { key: previous.key, names: previous.names } : previous,
      );
      router.replace(
        getNavigationUrl(
          `${path ?? APP_ROUTES.CHAT}${query ? `?${query}` : ""}`,
        ),
      );
    },
    [router],
  );

  useEffect(() => {
    if (key === answeredKeyRef.current) return;
    const written = writtenKeysRef.current.indexOf(key);
    if (written !== -1) {
      writtenKeysRef.current = writtenKeysRef.current.slice(written + 1);
      answeredKeyRef.current = key;
      setResult((previous) => ({ key, names: previous?.names ?? {} }));
      return;
    }
    writtenKeysRef.current = [];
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
    follow,
  };
}
