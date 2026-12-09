import { decodeCallerPermissions } from "@/lib/datasetPermissions/decode";

export const CHAT_SELECT_DISABLED_REASON =
  "You can't search this dataset, so it can't be used in chat";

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
