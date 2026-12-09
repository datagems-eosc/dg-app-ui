/**
 * Chat dataset hand-over — the one owner of how a dataset selection made on a
 * dataset list reaches Chat.
 *
 * Pages call `router.push(chatUrlForDatasets(selected))`; Chat reads the list
 * back with `readChatSelection(searchParams)`. The selection travels in the
 * Chat address (`/chat?datasets=<id>,<id>`), so it survives reload and
 * Back/Forward. Longer lists go to this tab's storage for a day and are
 * cleared on sign-out.
 *
 * Dataset IDs are GUIDs on the Gateway (`DatasetLookup.Ids`). Anything else is
 * dropped here, so a hand-edited address never sends a value that would fail
 * model binding and turn the whole dataset lookup into an error.
 */

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CHAT_PATH = "/chat";

/** About 1.9 kB of GUIDs; longer lists go through the tab-local store. */
export const MAX_URL_DATASETS = 50;

/**
 * Most datasets read from a `?datasets=` address. Far above what the app puts
 * there ({@link MAX_URL_DATASETS}); it stops a crafted address from sending
 * one oversized lookup to the Gateway.
 */
export const MAX_HANDOVER_DATASETS = 500;

/** Stored long lists older than this read as empty and are pruned on write. */
export const SELECTION_TTL_MS = 24 * 60 * 60 * 1000;

/** Key prefix of the stored long lists. */
export const HANDOVER_STORAGE_PREFIX = "dg.chatSelection.";
const STORAGE_PREFIX = HANDOVER_STORAGE_PREFIX;

/** The part of `URLSearchParams` / Next's `ReadonlyURLSearchParams` used here. */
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
}

interface ChatSelectionOptions {
  /** May throw (blocked site data); every access is guarded. */
  storage?: () => StorageLike | null;
  now?: () => number;
  randomId?: () => string;
}

/** Valid IDs only, each once, first occurrence wins, at most `max`. */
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
      typeof (parsed as StoredSelection).createdAt === "number"
    ) {
      return parsed as StoredSelection;
    }
  } catch {
    // A corrupted entry reads as missing.
  }
  return null;
}

/**
 * Lists longer than {@link MAX_URL_DATASETS} are written to `sessionStorage`
 * under a fresh random key and the address carries `?selection=<key>`.
 * `sessionStorage` is per tab and survives reload, so reload and Back keep the
 * selection without leaking it into other tabs. When storage is unavailable,
 * the long list falls back to the address form.
 */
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
    const keys: string[] = [];
    for (let i = 0; i < target.length; i += 1) {
      const key = target.key(i);
      if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      const entry = parseStored(target.getItem(key));
      if (!entry || entry.createdAt < cutoff) target.removeItem(key);
    }
  };

  const store = (ids: string[]): string | null => {
    const target = getStorage();
    if (!target) return null;
    try {
      prune(target);
      const ref = randomId();
      const entry: StoredSelection = { ids, createdAt: now() };
      target.setItem(`${STORAGE_PREFIX}${ref}`, JSON.stringify(entry));
      return ref;
    } catch {
      return null;
    }
  };

  const resolve = (ref: string): string[] => {
    const target = getStorage();
    if (!target) return [];
    try {
      const entry = parseStored(target.getItem(`${STORAGE_PREFIX}${ref}`));
      if (!entry || now() - entry.createdAt > SELECTION_TTL_MS) return [];
      return normalizeIds(entry.ids);
    } catch {
      return [];
    }
  };

  return {
    chatUrlForDatasets(ids: readonly string[]): string {
      const valid = normalizeIds(ids);
      if (valid.length === 0) return CHAT_PATH;
      if (valid.length > MAX_URL_DATASETS) {
        const ref = store(valid);
        if (ref) return `${CHAT_PATH}?selection=${encodeURIComponent(ref)}`;
      }
      return `${CHAT_PATH}?datasets=${valid.join(",")}`;
    },

    /**
     * The handed-over dataset IDs, valid and de-duplicated. A missing, empty,
     * malformed, unknown or expired value gives `[]`; this never throws.
     */
    readChatSelection(
      searchParams: SearchParamsLike | null | undefined,
    ): string[] {
      const ref = searchParams?.get("selection");
      if (ref) return resolve(ref);
      const raw = searchParams?.get("datasets");
      if (!raw) return [];
      // Only an address can be hand-edited; the app's own lists stay whole.
      return normalizeIds(raw.split(","), MAX_HANDOVER_DATASETS);
    },
  };
}

const defaultSelection = createChatSelection();

export const chatUrlForDatasets = defaultSelection.chatUrlForDatasets;
export const readChatSelection = defaultSelection.readChatSelection;
