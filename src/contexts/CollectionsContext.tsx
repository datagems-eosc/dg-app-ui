"use client";

import { usePathname } from "next/navigation";
import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useApi } from "@/hooks/useApi";
import logger, { logApiError } from "@/lib/logger";
import type { ApiCollection } from "@/types/collection";

interface CollectionsContextType {
  collections: ApiCollection[];
  apiCollections: ApiCollection[];
  extraCollections: ApiCollection[];
  isLoadingApiCollections: boolean;
  isLoadingExtraCollections: boolean;
  /** The built-in collection list could not be loaded (not just empty). */
  apiCollectionsFailed: boolean;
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
  const apiRef = useRef(api);
  useLayoutEffect(() => {
    apiRef.current = api;
  }, [api]);
  const [apiCollections, setApiCollections] = useState<ApiCollection[]>([]);
  const [extraCollections, setExtraCollections] = useState<ApiCollection[]>([]);
  const [isLoadingApiCollections, setIsLoadingApiCollections] = useState(true);
  const [isLoadingExtraCollections, setIsLoadingExtraCollections] =
    useState(true);
  // Which list failed its last load; opening another page asks again.
  const [failed, setFailed] = useState({ api: false, extra: false });
  const pathname = usePathname();

  useEffect(() => {
    if (api.hasToken) {
      fetchApiCollections();
      fetchExtraCollections();
    }
  }, [api.hasToken]);

  // A page change (including a tab inside a use-case workspace, whose layout
  // stays mounted) asks again only for a list whose last load failed. Only
  // the page decides; a failure does not trigger its own retry.
  useEffect(() => {
    if (!api.hasToken) return;
    if (failed.api) fetchApiCollections();
    if (failed.extra) fetchExtraCollections();
  }, [pathname]);

  async function fetchApiCollections() {
    const api = apiRef.current;
    setIsLoadingApiCollections(true);
    try {
      if (!api.hasToken) {
        logger.debug("Skipping fetchApiCollections - no token available");
        return;
      }
      const data = await api.queryCollections(COLLECTIONS_API_PAYLOAD);
      const items = Array.isArray(data.items) ? data.items : [];
      setApiCollections(items);
      setFailed((current) => ({ ...current, api: false }));
      logger.debug(
        { count: items.length },
        "Successfully fetched API collections",
      );
    } catch (err: unknown) {
      logApiError("fetchApiCollections", err);
      setFailed((current) => ({ ...current, api: true }));
    } finally {
      setIsLoadingApiCollections(false);
    }
  }

  async function fetchExtraCollections() {
    const api = apiRef.current;
    setIsLoadingExtraCollections(true);
    try {
      if (!api.hasToken) {
        logger.debug("Skipping fetchExtraCollections - no token available");
        return;
      }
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
      const data = await api.queryUserCollections(extraCollectionsPayload);
      const items = Array.isArray(data.items) ? data.items : [];
      setExtraCollections(items);
      setFailed((current) => ({ ...current, extra: false }));
      logger.debug(
        { count: items.length },
        "Successfully fetched extra collections",
      );
    } catch (err: unknown) {
      logApiError("fetchExtraCollections", err);
      setFailed((current) => ({ ...current, extra: true }));
    } finally {
      setIsLoadingExtraCollections(false);
    }
  }

  const refreshApiCollections = useCallback(async () => {
    await fetchApiCollections();
  }, [api.hasToken]);

  const refreshExtraCollections = useCallback(async () => {
    await fetchExtraCollections();
  }, [api.hasToken]);

  const refreshAllCollections = useCallback(async () => {
    await Promise.all([fetchApiCollections(), fetchExtraCollections()]);
  }, [api.hasToken]);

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
        apiCollectionsFailed: failed.api,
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
