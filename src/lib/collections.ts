import { GatewayError } from "@/lib/gatewayError";
import type { ApiCollection } from "@/types/collection";

export function collectionNameError(name: string) {
  return name.trim().length > 250 ? "Use 250 characters or fewer." : undefined;
}

export const managedScope = { contextRoles: ["dg_col-manage"] };
const listFields = ["id", "code", "name", "datasets.id"];
const managedListFields = [...listFields, "datasets.name"];
export const managedDetailFields = [
  ...listFields,
  "datasetCount",
  "permissions.editCollection",
  "permissions.deleteCollection",
];

type CollectionQuery = (
  payload: Record<string, unknown>,
) => Promise<{ items: ApiCollection[]; count: number }>;

export async function listCollections(
  query: CollectionQuery,
  options:
    | { kind: "managed" }
    | { kind: "platform"; excludedIds: string[] }
    | { kind: "picker"; ids?: string[] },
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
      ...(options.kind === "picker" && options.ids ? { ids: options.ids } : {}),
      project: {
        fields: platform
          ? listFields
          : options.kind === "picker"
            ? ["id", "name", "datasets.id", "permissions.editCollection"]
            : managedListFields,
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
  blocked?: string;
};

function blockedReason(collection: ApiCollection | undefined) {
  if (!collection) return "This collection is unavailable.";
  if (!allowsCollection(collection, "EditCollection"))
    return "You can’t edit this collection.";
}

export async function pendingAdditions(
  results: Addition[],
  query: CollectionQuery,
  signal: AbortSignal,
) {
  const ids = results
    .filter((r) => r.ids.length && !r.blocked)
    .map((r) => r.id);
  const collections = await listCollections(
    query,
    { kind: "picker", ids },
    () => !signal.aborted,
  );
  signal.throwIfAborted();
  const byId = new Map(collections.map((c) => [c.id, c]));
  return results.map((r) => {
    if (!r.ids.length || r.blocked) return r;
    const collection = byId.get(r.id);
    if (!collection) return { ...r, blocked: blockedReason(collection) };
    const missing = missingIds(collection, r.ids);
    return {
      ...r,
      ids: missing,
      blocked: missing.length ? blockedReason(collection) : undefined,
      added: (r.added ?? 0) + r.ids.length - missing.length,
    };
  });
}

export async function saveAdditions(
  targets: Addition[],
  add: (collectionId: string, id: string) => Promise<unknown>,
  signal: AbortSignal,
  query: CollectionQuery,
) {
  const results: Addition[] = [];
  for (const target of targets) {
    const failed: string[] = [];
    let blocked = target.blocked;
    let paused = false;
    for (const id of target.ids) {
      signal.throwIfAborted();
      if (blocked || paused) {
        failed.push(id);
        continue;
      }
      try {
        await add(target.id, id);
      } catch (error) {
        const status =
          error instanceof GatewayError ? error.details.status : null;
        if (status === 403) blocked = "You can’t edit this collection.";
        if (status === 404 && !signal.aborted) {
          const current = await listCollections(
            query,
            { kind: "picker", ids: [target.id] },
            () => !signal.aborted,
          ).catch(() => null);
          if (current)
            blocked = blockedReason(current.find((c) => c.id === target.id));
          else paused = true;
        }
        failed.push(id);
      }
    }
    results.push({
      ...target,
      ids: failed,
      blocked,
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
