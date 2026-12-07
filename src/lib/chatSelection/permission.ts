/**
 * Which datasets may be selected for chat (CS-02).
 *
 * Chat runs in-dataset discovery over the selection, which needs the user's
 * `SearchDataset` permission. The Gateway decides it; this only reads what it
 * returned, in one of two places: the user's global permissions
 * (`/principal/me`), or the dataset's own grant (`permissions.searchDataset`
 * projection, which lists dataset-specific grants only). Absent, unreadable
 * or denied data on both is not searchable: fail closed. Deferred permissions
 * are not read.
 */

import { decodeCallerPermissions } from "@/lib/datasetPermissions/decode";

/** Short reason shown on a disabled Select (placeholder wording, HI-06). */
export const CHAT_SELECT_DISABLED_REASON =
  "You can't search this dataset, so it can't be used in chat";

/**
 * The user's global permissions: `null` when the request failed, `undefined`
 * before it answered. Either falls back to the dataset's own grant.
 */
export type GlobalPermissions = readonly string[] | null | undefined;

export function hasGlobalSearch(globalPermissions: GlobalPermissions): boolean {
  return (
    Array.isArray(globalPermissions) &&
    globalPermissions.some(
      (permission) =>
        typeof permission === "string" &&
        permission.toLowerCase() === "searchdataset",
    )
  );
}

export function canChatWithDataset(
  dataset: { permissions?: unknown },
  globalPermissions?: GlobalPermissions,
): boolean {
  if (hasGlobalSearch(globalPermissions)) return true;
  const decoded = decodeCallerPermissions(dataset.permissions);
  return decoded.kind === "read" && decoded.capabilities.includes("search");
}
