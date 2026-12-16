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
import { ownCopy, type ShownError } from "@/lib/gatewayError";
import logger, { logApiError } from "@/lib/logger";
import type { ApiCollection } from "@/types/collection";

interface CollectionsContextType {
  collections: ApiCollection[];
  apiCollections: ApiCollection[];
  extraCollections: ApiCollection[];
  isLoadingApiCollections: boolean;
  isLoadingExtraCollections: boolean;
  /** Why the built-in collection list could not be loaded (not just empty). */
  apiCollectionsError: ShownError | null;
  addCollection: (name: string, datasetIds: string[]) => Promise<void>;
  updateCollection: (id: string, updates: any) => Promise<void>;
  removeCollection: (id: string) => Promise<void>;
  refreshApiCollections: () => Promise<void>;
  refreshExtraCollections: () => Promise<void>;
  refreshAllCollections: () => Promise<void>;
  notifyCollectionModified: () => void;
}

const CollectionsContext = createContext<CollectionsContextType | undefined>(
  undefined,
);

const COLLECTIONS_API_PAYLOAD = {
  project: {
    fields: [
      "id",
      "code",
      "name",
      "datasets.id",
      "datasets.code",
      "datasets.name",
      "datasetCount",
      "permissions.browseDataset",
    ],
  },
  page: {
    Offset: 0,
    Size: 50,
  },
  Order: {
    Items: ["+name"],
  },
  Metadata: {
    CountAll: true,
  },
};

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
  const [listScope, setListScope] = useState(sessionScope);
  const [apiCollections, setApiCollections] = useState<ApiCollection[]>([]);
  const [extraCollections, setExtraCollections] = useState<ApiCollection[]>([]);
  const [isLoadingApiCollections, setIsLoadingApiCollections] = useState(
    Boolean(sessionPrincipalId),
  );
  const [isLoadingExtraCollections, setIsLoadingExtraCollections] = useState(
    Boolean(sessionPrincipalId),
  );
  // Which list failed its last load; opening another page asks again.
  const [failed, setFailed] = useState<{
    api: ShownError | null;
    extra: boolean;
  }>({ api: null, extra: false });
  const pathname = usePathname();

  if (listScope !== sessionScope) {
    setListScope(sessionScope);
    setApiCollections([]);
    setExtraCollections([]);
    setIsLoadingApiCollections(Boolean(sessionPrincipalId));
    setIsLoadingExtraCollections(Boolean(sessionPrincipalId));
    setFailed({ api: null, extra: false });
  }

  useEffect(() => {
    fetchApiCollections();
    fetchExtraCollections();
  }, [sessionScope]);

  // A page change (including a tab inside a use-case workspace, whose layout
  // stays mounted) asks again only for a list whose last load failed. Only
  // the page decides; a failure does not trigger its own retry.
  useEffect(() => {
    if (failed.api) fetchApiCollections();
    if (failed.extra) fetchExtraCollections();
  }, [pathname]);

  async function fetchApiCollections() {
    const request = activeSession.current;
    if (!sessionScope.sessionPrincipalId || request?.scope !== sessionScope)
      return;
    setIsLoadingApiCollections(true);
    try {
      const data = await request.api.queryCollections(COLLECTIONS_API_PAYLOAD);
      if (activeSession.current?.scope !== sessionScope) return;
      const items = Array.isArray(data.items) ? data.items : [];
      setApiCollections(items);
      setFailed((current) => ({ ...current, api: null }));
      logger.debug(
        { count: items.length },
        "Successfully fetched API collections",
      );
    } catch (err: unknown) {
      if (activeSession.current?.scope !== sessionScope) return;
      logApiError("fetchApiCollections", err);
      setFailed((current) => ({
        ...current,
        api: ownCopy(err, ApiErrorMessage.FETCH_COLLECTIONS_FAILED),
      }));
    } finally {
      if (activeSession.current?.scope === sessionScope)
        setIsLoadingApiCollections(false);
    }
  }

  async function fetchExtraCollections() {
    const request = activeSession.current;
    if (!sessionScope.sessionPrincipalId || request?.scope !== sessionScope)
      return;
    setIsLoadingExtraCollections(true);
    try {
      const extraCollectionsPayload = {
        project: {
          fields: [
            "id",
            "code",
            "name",
            "datasets.id",
            "datasets.code",
            "datasets.name",
            "datasets.description",
            "datasets.license",
            "datasets.mimeType",
            "datasets.url",
            "datasets.version",
            "datasets.fieldOfScience",
            "datasets.keywords",
            "datasets.size",
            "datasets.datePublished",
            "datasets.collections.id",
            "datasets.collections.code",
            "datasets.collections.name",
            "datasets.collections.datasetCount",
            "datasets.permissions",
          ],
        },
        page: {
          Offset: 0,
          Size: 100,
        },
        Order: {
          Items: ["+createdAt"],
        },
        Metadata: {
          CountAll: true,
        },
        _timestamp: Date.now(),
        _cacheBust: Math.random().toString(36).substring(7),
      };
      const data = await request.api.queryUserCollections(
        extraCollectionsPayload,
      );
      if (activeSession.current?.scope !== sessionScope) return;
      const items = Array.isArray(data.items) ? data.items : [];
      setExtraCollections(items);
      setFailed((current) => ({ ...current, extra: false }));
      logger.debug(
        { count: items.length },
        "Successfully fetched extra collections",
      );
    } catch (err: unknown) {
      if (activeSession.current?.scope !== sessionScope) return;
      logApiError("fetchExtraCollections", err);
      setFailed((current) => ({ ...current, extra: true }));
    } finally {
      if (activeSession.current?.scope === sessionScope)
        setIsLoadingExtraCollections(false);
    }
  }

  const refreshApiCollections = useCallback(async () => {
    await fetchApiCollections();
  }, [sessionScope]);

  const refreshExtraCollections = useCallback(async () => {
    await fetchExtraCollections();
  }, [sessionScope]);

  const refreshAllCollections = useCallback(async () => {
    await Promise.all([fetchApiCollections(), fetchExtraCollections()]);
  }, [sessionScope]);

  const notifyCollectionModified = useCallback(() => {
    setTimeout(() => {
      refreshAllCollections();
    }, 100);
  }, [refreshAllCollections]);

  return (
    <CollectionsContext.Provider
      value={{
        collections: [...apiCollections, ...extraCollections],
        apiCollections,
        extraCollections,
        isLoadingApiCollections,
        isLoadingExtraCollections,
        apiCollectionsError: failed.api,
        addCollection: async (_name, _datasetIds) => {},
        updateCollection: async (_id, _updates) => {},
        removeCollection: async (_id) => {},
        refreshApiCollections,
        refreshExtraCollections,
        refreshAllCollections,
        notifyCollectionModified,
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
