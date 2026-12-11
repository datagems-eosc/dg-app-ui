import { GatewayError } from "@/lib/gatewayError";
import { logWarn } from "@/lib/logger";
import { keysWithPrefix, normalizeIds } from "./handover";

const PREFIX = "chatSelection:";
const VERSION = 1;

interface Entry {
  version: number;
  principalId: string;
  ids: string[];
}

const keyFor = (conversationId: string) => `${PREFIX}${conversationId}`;

const storage = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

function parse(value: string | null): Entry | null {
  if (!value) return null;
  try {
    const entry = JSON.parse(value) as Partial<Entry> | null;
    if (
      entry?.version !== VERSION ||
      typeof entry.principalId !== "string" ||
      !Array.isArray(entry.ids) ||
      normalizeIds(entry.ids).length !== entry.ids.length
    ) {
      return null;
    }
    return entry as Entry;
  } catch {
    return null;
  }
}

export function storeConversationSelection(
  conversationId: string,
  principalId: string | null,
  ids: readonly string[],
): void {
  if (!principalId) return;
  const entry: Entry = {
    version: VERSION,
    principalId,
    ids: normalizeIds(ids),
  };
  try {
    storage()?.setItem(keyFor(conversationId), JSON.stringify(entry));
  } catch {}
}

export function readConversationSelection(
  conversationId: string,
  principalId: string | null,
): string[] | null {
  if (!principalId) return null;
  try {
    const target = storage();
    const entry = parse(target?.getItem(keyFor(conversationId)) ?? null);
    if (!entry) return null;
    if (entry.principalId !== principalId) {
      target?.removeItem(keyFor(conversationId));
      return null;
    }
    return entry.ids;
  } catch {
    return null;
  }
}

export function clearConversationSelection(conversationId: string): void {
  try {
    storage()?.removeItem(keyFor(conversationId));
  } catch {}
}

export function clearConversationSelections(): void {
  try {
    const target = storage();
    if (!target) return;
    for (const key of keysWithPrefix(target, PREFIX)) target.removeItem(key);
  } catch {}
}

export interface ConversationDatasetLink {
  id: string;
  eTag: string;
  datasetId: string;
}

export interface ConversationDatasetLinks {
  eTag: string;
  links: ConversationDatasetLink[];
}

export type ConversationDatasetPatchItem =
  | { id: string; datasetId: string; eTag: string }
  | { id: null; datasetId: string };

const HASH_CONFLICT = 107;

interface ConversationDatasetsApi {
  getConversationDatasetLinks(id: string): Promise<ConversationDatasetLinks>;
  patchConversationDatasets(
    id: string,
    items: readonly ConversationDatasetPatchItem[],
    eTag: string,
  ): Promise<void>;
}

const isHashConflict = (error: unknown) =>
  error instanceof GatewayError && error.details.code === HASH_CONFLICT;

const key = (id: string) => id.toLowerCase();

function patchItems(
  links: readonly ConversationDatasetLink[],
  datasetIds: readonly string[],
): ConversationDatasetPatchItem[] | null {
  const byDataset = new Map(links.map((link) => [key(link.datasetId), link]));
  const wanted = new Set(datasetIds.map(key));
  if (
    wanted.size === byDataset.size &&
    [...wanted].every((id) => byDataset.has(id))
  ) {
    return null;
  }
  return normalizeIds(datasetIds).map((datasetId) => {
    const link = byDataset.get(key(datasetId));
    return link
      ? { id: link.id, datasetId, eTag: link.eTag }
      : { id: null, datasetId };
  });
}

export async function saveConversationSelection(
  api: ConversationDatasetsApi,
  conversationId: string,
  datasetIds: readonly string[],
): Promise<boolean> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const current = await api.getConversationDatasetLinks(conversationId);
      const items = patchItems(current.links, datasetIds);
      if (!items) return true;
      await api.patchConversationDatasets(conversationId, items, current.eTag);
      return true;
    } catch (error) {
      if (attempt < 2 && isHashConflict(error)) continue;
      logWarn("Conversation datasets could not be saved", {
        attempts: attempt,
        status: error instanceof GatewayError ? error.details.status : null,
        code: error instanceof GatewayError ? error.details.code : null,
      });
      return false;
    }
  }
}
