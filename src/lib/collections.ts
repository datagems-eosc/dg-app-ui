import { GatewayError } from "@/lib/gatewayError";
import type { ApiCollection } from "@/types/collection";

export function collectionNameError(name: string) {
  return name.trim().length > 250 ? "Use 250 characters or fewer." : undefined;
}

export const managedScope = { contextRoles: ["dg_col-manage"] };
const fields = [
  "id",
  "code",
  "name",
  "datasets.id",
  "datasets.code",
  "datasets.name",
  "datasetCount",
];
export const managedFields = [
  ...fields,
  "permissions.editCollection",
  "permissions.deleteCollection",
];

export async function listCollections(
  query: (
    payload: Record<string, unknown>,
  ) => Promise<{ items: ApiCollection[]; count: number }>,
  options:
    | { kind: "managed" }
    | { kind: "platform"; excludedIds: string[] }
    | { kind: "picker" },
  current: () => boolean,
) {
  const platform = options.kind === "platform";
  const scope =
    options.kind === "platform"
      ? options.excludedIds.length
        ? { excludedIds: options.excludedIds }
        : {}
      : managedScope;
  const items: ApiCollection[] = [];
  const ids = new Set<string>();
  while (current()) {
    const data = await query({
      ...scope,
      project: {
        fields: platform
          ? fields
          : options.kind === "picker"
            ? ["id", "name", "datasets.id", "permissions.editCollection"]
            : managedFields,
      },
      page: { Offset: items.length, Size: 100 },
      Order: { Items: ["+name", "+id"] },
      Metadata: { CountAll: true },
    });
    if (
      !Array.isArray(data?.items) ||
      !Number.isInteger(data.count) ||
      data.count < 0
    )
      throw new Error("Invalid collection list response");
    for (const item of data.items) {
      if (
        typeof item?.id !== "string" ||
        !item.id ||
        typeof item.name !== "string" ||
        ids.has(item.id) ||
        (item.datasets != null && !Array.isArray(item.datasets))
      )
        throw new Error("Invalid or repeated collection");
      ids.add(item.id);
      items.push(item);
    }
    if (items.length === data.count) break;
    if (!data.items.length || items.length > data.count)
      throw new Error("Incomplete collection list");
  }
  return items;
}

export function allowsCollection(
  collection: ApiCollection,
  permission: "EditCollection" | "DeleteCollection",
) {
  return (
    Array.isArray(collection.permissions) &&
    collection.permissions.some(
      (p) =>
        typeof p === "string" && p.toLowerCase() === permission.toLowerCase(),
    )
  );
}

export function missingIds(collection: ApiCollection, selected: string[]) {
  const present = new Set(collection.datasets?.map((d) => d.id));
  return [...new Set(selected)].filter((id) => !present.has(id));
}

export type Addition = {
  id: string;
  name: string;
  ids: string[];
  added?: number;
  denied?: boolean;
};

export async function saveAdditions(
  targets: Addition[],
  add: (collectionId: string, id: string) => Promise<unknown>,
  signal: AbortSignal,
) {
  const results: Addition[] = [];
  for (const target of targets) {
    const failed: string[] = [];
    let denied = target.denied;
    for (const id of target.ids) {
      signal.throwIfAborted();
      if (denied) {
        failed.push(id);
        continue;
      }
      try {
        await add(target.id, id);
      } catch (error) {
        denied = error instanceof GatewayError && error.details.status === 403;
        failed.push(id);
      }
    }
    results.push({
      ...target,
      ids: failed,
      denied,
      added: (target.added ?? 0) + target.ids.length - failed.length,
    });
  }
  signal.throwIfAborted();
  return results;
}
export function saveMessage(
  action: "created" | "renamed",
  target: { id: string; name: string },
  known: ApiCollection[],
) {
  return (
    "Collection " +
    action +
    "." +
    (known.some((c) => c.id !== target.id && c.name === target.name)
      ? " Another collection has the same name."
      : "")
  );
}
