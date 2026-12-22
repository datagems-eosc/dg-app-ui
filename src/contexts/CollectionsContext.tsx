"use client";

import { usePathname } from "next/navigation";
import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useApi } from "@/hooks/useApi";
import { ApiErrorMessage } from "@/lib/apiErrors";
import { listCollections } from "@/lib/collections";
import { GatewayError, ownCopy, type ShownError } from "@/lib/gatewayError";
import { logApiError } from "@/lib/logger";
import type { ApiCollection } from "@/types/collection";

interface CollectionsContextType {
  collections: ApiCollection[];
  apiCollections: ApiCollection[];
  extraCollections: ApiCollection[];
  isLoadingApiCollections: boolean;
  isLoadingExtraCollections: boolean;
  managedError: ShownError | null;
  apiCollectionsError: ShownError | null;
  refreshApiCollections: () => Promise<void>;
  refreshExtraCollections: () => Promise<void>;
  refreshAllCollections: () => Promise<void>;
  notifyCollectionModified: () => void;
}

const CollectionsContext = createContext<CollectionsContextType | undefined>(
  undefined,
);

function emptyState(scope: { sessionPrincipalId: string | null | undefined }) {
  return {
    scope,
    managed: [] as ApiCollection[],
    platform: [] as ApiCollection[],
    loading: Boolean(scope.sessionPrincipalId),
    managedLoading: Boolean(scope.sessionPrincipalId),
    error: null as ShownError | null,
    managedError: null as ShownError | null,
  };
}

export function CollectionsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const api = useApi();
  const { sessionPrincipalId } = api;
  const sessionScope = useMemo(
    () => ({ sessionPrincipalId }),
    [sessionPrincipalId],
  );
  const activeSession = useRef<{
    api: typeof api;
    scope: typeof sessionScope;
  } | null>(null);
  useLayoutEffect(() => {
    activeSession.current = { api, scope: sessionScope };
    return () => {
      activeSession.current = null;
    };
  }, [api, sessionScope]);
  const [state, setState] = useState(() => emptyState(sessionScope));
  const generation = useRef(0);
  const pathname = usePathname();
  const visible =
    state.scope === sessionScope ? state : emptyState(sessionScope);

  const refresh = useCallback(
    async (existing?: ApiCollection[]) => {
      if (
        !sessionScope.sessionPrincipalId ||
        activeSession.current?.scope !== sessionScope
      )
        return;
      const run = ++generation.current;
      const current = () =>
        run === generation.current &&
        activeSession.current?.scope === sessionScope;
      setState((previous) => ({
        ...(previous.scope === sessionScope
          ? previous
          : emptyState(sessionScope)),
        scope: sessionScope,
        loading: true,
        managedLoading: !existing,
        error: null,
        managedError: null,
      }));
      let managed = existing;
      try {
        managed ??= await listCollections(
          activeSession.current.api.queryUserCollections,
          { kind: "managed" },
          current,
        );
        if (!current()) return;
        const mine = managed;
        const ids = new Set(mine.map((c) => c.id));
        setState((s) => ({
          ...s,
          managed: mine,
          managedLoading: false,
          platform: s.platform.filter((c) => !ids.has(c.id)),
        }));
        const platform = await listCollections(
          activeSession.current.api.queryCollections,
          { kind: "platform", excludedIds: [...ids] },
          current,
        );
        if (current())
          setState((s) => ({
            ...s,
            platform: platform.filter((c) => !ids.has(c.id)),
            loading: false,
          }));
      } catch (error) {
        if (!current()) return;
        logApiError("fetchCollections", error);
        const message = ownCopy(
          error,
          ApiErrorMessage.FETCH_COLLECTIONS_FAILED,
        );
        const status =
          error instanceof GatewayError ? error.details.status : null;
        setState((s) => ({
          ...s,
          platform: !managed && (!status || status >= 500) ? s.platform : [],
          managed: managed ?? [],
          loading: false,
          managedLoading: false,
          error: message,
          managedError: managed ? null : message,
        }));
      }
    },
    [sessionScope],
  );
  const refreshAllCollections = useCallback(() => refresh(), [refresh]);
  useEffect(() => {
    if (!sessionScope.sessionPrincipalId) {
      setState(emptyState(sessionScope));
      return;
    }
    void refresh();
  }, [refresh, sessionScope]);
  useEffect(() => {
    if (visible.error)
      void refresh(visible.managedError ? undefined : visible.managed);
  }, [pathname]);
  const { platform: apiCollections, managed: extraCollections } = visible;
  const sessionLoading = api.authAvailability === "loading";
  const collections = useMemo(
    () => [...apiCollections, ...extraCollections],
    [apiCollections, extraCollections],
  );
  return (
    <CollectionsContext.Provider
      value={{
        collections,
        apiCollections,
        extraCollections,
        isLoadingApiCollections: sessionLoading || visible.loading,
        isLoadingExtraCollections: sessionLoading || visible.managedLoading,
        apiCollectionsError: visible.error,
        managedError: visible.managedError,
        refreshApiCollections: refreshAllCollections,
        refreshExtraCollections: refreshAllCollections,
        refreshAllCollections,
        notifyCollectionModified: refreshAllCollections,
      }}
    >
      {children}
    </CollectionsContext.Provider>
  );
}

export function useCollections() {
  const context = useContext(CollectionsContext);
  if (context === undefined) {
    throw new Error("useCollections must be used within a CollectionsProvider");
  }
  return context;
}
