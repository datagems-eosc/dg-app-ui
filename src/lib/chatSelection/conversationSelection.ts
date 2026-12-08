/**
 * A conversation's live chat selection in this tab (D18).
 *
 * Chat writes it on every selection change and reads it first when the
 * conversation reopens, so details → Back and reload keep what the user left.
 * It lives in `sessionStorage` (per tab, cleared with the tab) under
 * `chatSelection:<conversationId>`, tagged with the principal that wrote it.
 * The Gateway copy is saved only after an answer ({@link
 * saveConversationSelection}). Every storage access is guarded: blocked
 * storage reads as no entry and never throws.
 */

import { GatewayError } from "@/lib/gatewayError";
import { logWarn } from "@/lib/logger";
import { normalizeIds } from "./handover";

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

/** Removes every conversation's entry, e.g. on sign-out. */
export function clearConversationSelections(): void {
  try {
    const target = storage();
    if (!target) return;
    const keys: string[] = [];
    for (let i = 0; i < target.length; i += 1) {
      const key = target.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    for (const key of keys) target.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}

/** The Gateway's "etag conflict" error code (`errors.json` `HashConflict`). */
const HASH_CONFLICT = 107;

interface ConversationDatasetsApi {
  getConversationETag(id: string): Promise<string>;
  patchConversationDatasets(
    id: string,
    datasetIds: readonly string[],
    eTag: string,
  ): Promise<void>;
}

const isHashConflict = (error: unknown) =>
  error instanceof GatewayError && error.details.code === HASH_CONFLICT;

/**
 * Saves the selection that answered a question as the conversation's
 * datasets. The ETag changes after every answer, so it is read right before
 * the patch, and once more after a conflict. Never throws: a failure is
 * logged without IDs and the tab keeps its selection. Resolves to whether
 * the save went through.
 */
export async function saveConversationSelection(
  api: ConversationDatasetsApi,
  conversationId: string,
  datasetIds: readonly string[],
): Promise<boolean> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const eTag = await api.getConversationETag(conversationId);
      await api.patchConversationDatasets(conversationId, datasetIds, eTag);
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
