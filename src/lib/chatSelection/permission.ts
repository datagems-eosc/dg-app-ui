/**
 * Which datasets may be selected for chat (CS-02).
 *
 * Chat runs in-dataset discovery over the selection, which needs the user's
 * `SearchDataset` grant. The Gateway decides that grant; this only reads what
 * it returned on the dataset (`permissions.searchDataset` projection). Absent,
 * unreadable or denied permission data is not searchable: fail closed.
 */

import { decodeCallerPermissions } from "@/lib/datasetPermissions/decode";

/** Short reason shown on a disabled Select (placeholder wording, HI-06). */
export const CHAT_SELECT_DISABLED_REASON =
  "You can't search this dataset, so it can't be used in chat";

export function canChatWithDataset(dataset: {
  permissions?: unknown;
}): boolean {
  const decoded = decodeCallerPermissions(dataset.permissions);
  return decoded.kind === "read" && decoded.capabilities.includes("search");
}
