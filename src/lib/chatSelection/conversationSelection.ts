/**
 * A conversation's live chat selection in this tab (D18).
 *
 * Chat writes it on every selection change and reads it first when the
 * conversation reopens, so details → Back and reload keep what the user left.
 * It lives in `sessionStorage` (per tab, cleared with the tab) under
 * `chatSelection:<conversationId>`, tagged with the principal that wrote it.
 * The Gateway copy is saved before each question in an existing
 * conversation ({@link saveConversationSelection}). Every storage access is
 * guarded: blocked storage reads as no entry and never throws.
 */

import { GatewayError } from "@/lib/gatewayError";
import { logWarn } from "@/lib/logger";
import { HANDOVER_STORAGE_PREFIX, normalizeIds } from "./handover";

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
  } catch {
    // Full or blocked storage: the selection just isn't kept.
  }
}

/**
 * The stored selection, `[]` when the user deselected everything, or `null`
 * when there is no usable entry. Another principal's entry is removed.
 */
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
  } catch {
    // Nothing to clear.
  }
}

/**
 * Removes every conversation's entry and every handed-over list, e.g. on
 * sign-out, so none reaches the next user of this tab.
 */
export function clearConversationSelections(): void {
  try {
    const target = storage();
    if (!target) return;
    const keys: string[] = [];
    for (let i = 0; i < target.length; i += 1) {
      const key = target.key(i);
      if (key?.startsWith(PREFIX) || key?.startsWith(HANDOVER_STORAGE_PREFIX)) {
        keys.push(key);
      }
    }
    for (const key of keys) target.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}

/** A saved link between the conversation and one dataset. */
export interface ConversationDatasetLink {
  id: string;
  eTag: string;
  datasetId: string;
}

/** The conversation's ETag and its saved dataset links, read before a save. */
export interface ConversationDatasetLinks {
  eTag: string;
  links: ConversationDatasetLink[];
}

/** One entry of the save: a kept link with its id and ETag, or a new one. */
export type ConversationDatasetPatchItem =
  | { id: string; datasetId: string; eTag: string }
  | { id: null; datasetId: string };

/** The Gateway's "etag conflict" error code (`errors.json` `HashConflict`). */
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

/**
 * The save for `datasetIds`, built like the Gateway's own
 * `SetConversationDatasets`: a dataset already saved keeps its link (id and
 * ETag), a new one gets `id: null`, and links left out are deleted. `null`
 * when the selection equals the saved set.
 */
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

/**
 * Saves the selection a question is asked with as the conversation's
 * datasets; the search endpoints don't store them. The ETag goes stale only
 * on a rename, but is read with the links right before the save, and once
 * more after a conflict. Never throws: a failure is logged without IDs and
 * the tab keeps its selection. Resolves to whether the saved set now matches.
 */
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
