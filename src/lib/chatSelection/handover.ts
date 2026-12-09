const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CHAT_PATH = "/chat";

export const MAX_URL_DATASETS = 50;

export const MAX_HANDOVER_DATASETS = 500;

export const SELECTION_TTL_MS = 24 * 60 * 60 * 1000;

const STORAGE_PREFIX = "dg.chatSelection.";

export interface SearchParamsLike {
  get(name: string): string | null;
}

type StorageLike = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem" | "key" | "length"
>;

interface StoredSelection {
  ids: string[];
  createdAt: number;
  principalId: string;
}

interface ChatSelectionOptions {
  storage?: () => StorageLike | null;
  now?: () => number;
  randomId?: () => string;
}

export function keysWithPrefix(
  target: Pick<Storage, "key" | "length">,
  prefix: string,
): string[] {
  const keys: string[] = [];
  for (let i = 0; i < target.length; i += 1) {
    const key = target.key(i);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  return keys;
}

export function normalizeIds(
  ids: readonly unknown[],
  max = Number.POSITIVE_INFINITY,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of ids) {
    if (result.length >= max) break;
    const id = typeof raw === "string" ? raw.trim() : "";
    const key = id.toLowerCase();
    if (!GUID.test(id) || seen.has(key)) continue;
    seen.add(key);
    result.push(id);
  }
  return result;
}

const defaultStorage = (): StorageLike | null =>
  typeof window === "undefined" ? null : window.sessionStorage;

const defaultRandomId = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

function parseStored(value: string | null): StoredSelection | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      Array.isArray((parsed as StoredSelection).ids) &&
      typeof (parsed as StoredSelection).createdAt === "number" &&
      typeof (parsed as StoredSelection).principalId === "string"
    ) {
      return parsed as StoredSelection;
    }
  } catch {}
  return null;
}

export function createChatSelection({
  storage = defaultStorage,
  now = Date.now,
  randomId = defaultRandomId,
}: ChatSelectionOptions = {}) {
  const getStorage = (): StorageLike | null => {
    try {
      return storage();
    } catch {
      return null;
    }
  };

  const prune = (target: StorageLike) => {
    const cutoff = now() - SELECTION_TTL_MS;
    for (const key of keysWithPrefix(target, STORAGE_PREFIX)) {
      const entry = parseStored(target.getItem(key));
      if (!entry || entry.createdAt < cutoff) target.removeItem(key);
    }
  };

  const store = (
    ids: string[],
    principalId: string,
    ref = randomId(),
  ): string | null => {
    const target = getStorage();
    if (!target) return null;
    try {
      prune(target);
      const entry: StoredSelection = { ids, createdAt: now(), principalId };
      target.setItem(`${STORAGE_PREFIX}${ref}`, JSON.stringify(entry));
      return ref;
    } catch {
      return null;
    }
  };

  const resolve = (ref: string, principalId: string): string[] => {
    const target = getStorage();
    if (!target) return [];
    try {
      const entry = parseStored(target.getItem(`${STORAGE_PREFIX}${ref}`));
      if (
        !entry ||
        entry.principalId !== principalId ||
        now() - entry.createdAt > SELECTION_TTL_MS
      ) {
        return [];
      }
      return normalizeIds(entry.ids);
    } catch {
      return [];
    }
  };

  const ownedBy = (ref: string, principalId: string): boolean => {
    try {
      const entry = parseStored(
        getStorage()?.getItem(`${STORAGE_PREFIX}${ref}`) ?? null,
      );
      return entry?.principalId === principalId;
    } catch {
      return false;
    }
  };

  const handoverParam = (
    ids: readonly string[],
    principalId: string | null,
    currentRef?: string | null,
  ): string => {
    const valid = normalizeIds(ids);
    if (valid.length === 0) return "";
    if (valid.length > MAX_URL_DATASETS && principalId) {
      const ref =
        currentRef && ownedBy(currentRef, principalId)
          ? store(valid, principalId, currentRef)
          : store(valid, principalId);
      if (ref) return `selection=${encodeURIComponent(ref)}`;
    }
    return `datasets=${valid.join(",")}`;
  };

  return {
    chatUrlForDatasets(
      ids: readonly string[],
      principalId: string | null,
    ): string {
      const param = handoverParam(ids, principalId);
      return param ? `${CHAT_PATH}?${param}` : CHAT_PATH;
    },

    handoverQuery(
      searchParams: URLSearchParams,
      ids: readonly string[],
      principalId: string | null,
    ): string {
      const rest = new URLSearchParams(searchParams);
      const currentRef = rest.get("selection");
      rest.delete("datasets");
      rest.delete("selection");
      return [rest.toString(), handoverParam(ids, principalId, currentRef)]
        .filter(Boolean)
        .join("&");
    },

    readChatSelection(
      searchParams: SearchParamsLike | null | undefined,
      principalId: string | null,
    ): string[] {
      const ref = searchParams?.get("selection");
      if (ref) return principalId ? resolve(ref, principalId) : [];
      const raw = searchParams?.get("datasets");
      if (!raw) return [];
      return normalizeIds(raw.split(","), MAX_HANDOVER_DATASETS);
    },

    clearStoredHandovers(): void {
      const target = getStorage();
      if (!target) return;
      try {
        for (const key of keysWithPrefix(target, STORAGE_PREFIX)) {
          target.removeItem(key);
        }
      } catch {}
    },
  };
}

const defaultSelection = createChatSelection();

export const chatUrlForDatasets = defaultSelection.chatUrlForDatasets;
export const readChatSelection = defaultSelection.readChatSelection;
export const clearStoredHandovers = defaultSelection.clearStoredHandovers;
export const handoverQuery = defaultSelection.handoverQuery;
