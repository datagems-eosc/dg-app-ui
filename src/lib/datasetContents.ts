import {
  buildFilePreviews,
  type FilePreviewEntry,
  parseProfileRaw,
} from "./datasetProfile";
import {
  deriveProfileMetadata,
  formatLabel,
  parseBytes,
} from "./datasetProfileMetadata";
import { formatFileSize } from "./utils";

/**
 * A PDF or JSON preview fetches the whole original file, so larger files are
 * not fetched for preview (DD-22) until the profiler produces capped previews.
 */
export const MAX_PREVIEW_BYTES = 10 * 1024 * 1024;

export type ContentKind = "file" | "sheet" | "table";

type ProfileMetadata = ReturnType<typeof deriveProfileMetadata>;

export type ContentSummary = ProfileMetadata["profiling"][number];

/**
 * Why the original bytes of a PDF or JSON are not fetched for its preview:
 * over the cap, or the profile gives no usable size, so the cap cannot be
 * checked (DD-22).
 */
export type PreviewLimit = "tooLarge" | "sizeUnknown";

/** One file, Excel sheet or database table the page can show. */
export interface DatasetContentItem {
  /**
   * The row's key: unique within the contents, even when the profile repeats
   * an id, and never equal to a profile id, so it is not passed to the Gateway.
   */
  id: string;
  /** The profile node's id as the profile gives it; not unique. */
  sourceId: string;
  /** As the profile gives it (DD-20). */
  name: string;
  kind: ContentKind;
  format?: string;
  size?: string;
  rows?: number;
  columns?: number;
  /** The preview data the profile holds, when it has any. */
  entry?: FilePreviewEntry;
  previewLimit?: PreviewLimit;
  /**
   * The profile gives this FileObject id to more than one file, so nothing
   * tied to the id (preview, summaries, download) can be attributed to it.
   */
  ambiguous: boolean;
  summaries: ContentSummary[];
  /** The FileObject holding the original bytes; a table has none. */
  downloadId?: string;
  downloadName?: string;
  /** The workbook or database connection the sheet or table belongs to. */
  parentName?: string;
}

export interface DatasetContents {
  items: DatasetContentItem[];
  /** Summaries the profile links to no item. */
  unlinked: ContentSummary[];
  /** A profile was given but could not be read. */
  unreadable: boolean;
  noun: { one: string; many: string };
  /** Every item has the same format, so rows need not repeat it. */
  sameFormat: boolean;
  /** Items come from more than one workbook or database, so rows name it. */
  severalParents: boolean;
}

type GraphNode = NonNullable<
  NonNullable<ReturnType<typeof parseProfileRaw>>["nodes"]
>[number];
type IdNode = GraphNode & { id: string };

const NOUNS: Record<ContentKind, DatasetContents["noun"]> = {
  file: { one: "file", many: "files" },
  sheet: { one: "sheet", many: "sheets" },
  table: { one: "table", many: "tables" },
};

const SPREADSHEET_FORMAT = /spreadsheetml|ms-excel|opendocument\.spreadsheet/i;

/**
 * Connection properties that name the profile's node rather than the source
 * it connects to. Two connections whose labels and every other property
 * (name, encodingFormat, type, host, …) are equal describe the same source.
 */
const CONNECTION_IDENTIFIERS = new Set(["@id", "id"]);

/**
 * Connection properties that may name a connection in the picker. Anything
 * else (user, password, connection URL, …) can carry credentials.
 */
const DATABASE_NAME_KEYS = ["database", "databaseName", "dbname"];

const has = (node: GraphNode | undefined, label: string) =>
  !!node?.labels?.includes(label);
const nameOf = (node: GraphNode | undefined) =>
  String(node?.properties?.name ?? "");

/** A canonical form of a connection: labels and non-identifier properties. */
function connectionIdentity(node: GraphNode | undefined) {
  const properties = Object.entries(node?.properties ?? {})
    .filter(([key]) => !CONNECTION_IDENTIFIERS.has(key))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify([[...(node?.labels ?? [])].sort(), properties]);
}

/** A host name without user info, port or scheme; nothing if unreadable. */
function safeHost(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const text = value.trim();
  try {
    const url = new URL(text.includes("://") ? text : `db://${text}`);
    return url.hostname || undefined;
  } catch {
    return undefined;
  }
}

/** A plain database name; anything shaped like a connection string is dropped. */
function safeDatabase(node: GraphNode) {
  for (const key of DATABASE_NAME_KEYS) {
    const value = node.properties?.[key];
    if (typeof value === "string" && /^[\w.-]+$/.test(value.trim()))
      return value.trim();
  }
  return undefined;
}

/**
 * Names for distinct connections. When names repeat, each gets its host or
 * database name if those tell the connections apart, else "Connection N".
 * Only those allowlisted fields are shown: other properties can hold
 * credentials.
 */
function connectionNames(connections: GraphNode[]) {
  const names = new Map<GraphNode, string>();
  for (const node of connections) {
    const same = connections.filter((other) => nameOf(other) === nameOf(node));
    if (same.length === 1) {
      names.set(node, nameOf(node));
      continue;
    }
    const detailOf = (other: GraphNode) =>
      [safeHost(other.properties?.host), safeDatabase(other)]
        .filter(Boolean)
        .join(", ");
    const details = same.map(detailOf);
    const distinct =
      details.every(Boolean) && new Set(details).size === details.length;
    const detail = distinct
      ? detailOf(node)
      : `Connection ${same.indexOf(node) + 1}`;
    names.set(node, `${nameOf(node)} (${detail})`);
  }
  return names;
}

/** A row key for a node, apart from every profile id ("f:" or "d:<n>:"). */
const rowKey = (id: string, copy?: number) =>
  copy === undefined ? `f:${id}` : `d:${copy}:${id}`;

/**
 * The facts bar's counts, from the items "Inside this dataset" lists: tables
 * as listed, and files as original files, so a workbook counts once however
 * many of its sheets are listed. A file whose id the profile repeats has no
 * download id and counts on its own.
 */
export function countContents({ items }: DatasetContents) {
  const originals = new Set<string>();
  let files = 0;
  for (const item of items) {
    if (item.kind === "table") continue;
    if (!item.downloadId) files += 1;
    else originals.add(item.downloadId);
  }
  return {
    files: files + originals.size,
    tables: items.filter((item) => item.kind === "table").length,
  };
}

export function hasDatasetContents({ items, unlinked }: DatasetContents) {
  return items.length > 0 || unlinked.length > 0;
}

/**
 * Files, Excel sheets and database tables from the profile graph. Sheets and
 * tables come only from `containedIn` relationships, never from names: a
 * workbook opens to its sheets and a database to its tables, and a profile
 * without that structure stays a flat list of files. A file contained in
 * another file is a sheet only with spreadsheet evidence (an EXCEL or Sheet
 * label, or a spreadsheet encodingFormat on the container).
 */
export function readDatasetContents(
  raw: unknown,
  /** The profile's metadata when the caller has derived it already. */
  metadata: ProfileMetadata = deriveProfileMetadata(raw),
): DatasetContents {
  const graph = parseProfileRaw(raw);
  const nodes = graph?.nodes ?? [];
  const edges = graph?.edges ?? [];
  const nodeById = new Map<string, GraphNode>();
  const repeated = new Set<string>();
  for (const node of nodes) {
    if (!node.id) continue;
    if (nodeById.has(node.id) && has(node, "cr:FileObject"))
      repeated.add(node.id);
    else nodeById.set(node.id, node);
  }
  const entries = new Map(
    buildFilePreviews(raw).map((entry) => [entry.id, entry]),
  );
  const files = nodes.filter(
    (node): node is IdNode => !!node.id && has(node, "cr:FileObject"),
  );
  // An id the profile gives to several files names none of them.
  const fileIds = new Set(
    files.map((node) => node.id).filter((id) => !repeated.has(id)),
  );

  const targets = (type: string) => {
    const map = new Map<string, string[]>();
    for (const { from, to, labels } of edges) {
      if (!from || !to || labels?.[0] !== type) continue;
      map.set(from, [...(map.get(from) ?? []), to]);
    }
    return map;
  };
  const fieldsOf = targets("field");
  const sourcesOf = targets("source/fileObject");
  const recordSets = nodes.filter((node) => has(node, "cr:RecordSet"));

  // Summaries reach a file through record set -> field -> source file.
  const { profiling } = metadata;
  const onlyFile =
    files.length === 1 && recordSets.length === 1 && fileIds.size === 1
      ? files[0].id
      : undefined;
  const summariesOf = new Map<string, ContentSummary[]>();
  const linkedSummaries = new Set<string>();
  for (const summary of profiling) {
    const linked = new Set(
      (fieldsOf.get(summary.id) ?? [])
        .flatMap((field) => sourcesOf.get(field) ?? [])
        .filter((id) => fileIds.has(id)),
    );
    if (linked.size === 0 && onlyFile) linked.add(onlyFile);
    for (const id of linked) {
      summariesOf.set(id, [...(summariesOf.get(id) ?? []), summary]);
      linkedSummaries.add(summary.id);
    }
  }

  const copiesSeen = new Map<string, number>();
  const toItem = (node: IdNode): DatasetContentItem => {
    const name = nameOf(node);
    const bytes = parseBytes(node.properties?.contentSize);
    if (repeated.has(node.id)) {
      const copy = (copiesSeen.get(node.id) ?? 0) + 1;
      copiesSeen.set(node.id, copy);
      return {
        id: rowKey(node.id, copy),
        sourceId: node.id,
        name,
        kind: "file",
        format: formatLabel(node.properties),
        size: bytes ? formatFileSize(bytes) : undefined,
        ambiguous: true,
        summaries: [],
      };
    }
    const entry = entries.get(node.id);
    const tabular = entry?.data.type === "tabular" ? entry.data : undefined;
    const fetchesOriginal =
      entry?.data.type === "pdf" || entry?.data.type === "json";
    return {
      id: rowKey(node.id),
      sourceId: node.id,
      name,
      kind: "file",
      format: formatLabel(node.properties),
      size: bytes ? formatFileSize(bytes) : undefined,
      rows: tabular?.totalRows,
      columns: tabular?.columns.length,
      entry,
      previewLimit: !fetchesOriginal
        ? undefined
        : !bytes
          ? "sizeUnknown"
          : bytes > MAX_PREVIEW_BYTES
            ? "tooLarge"
            : undefined,
      ambiguous: false,
      summaries: summariesOf.get(node.id) ?? [],
      downloadId: node.id,
      downloadName: name,
    };
  };

  // A sheet or table belongs to the first workbook or database connection it
  // is `containedIn`. A folder (`cr:FileSet`) is not a container here, and
  // neither is a file without spreadsheet evidence (DE08).
  const containedIn = targets("containedIn");
  const isWorkbook = (container: GraphNode | undefined, child: GraphNode) =>
    has(container, "cr:FileObject") &&
    (has(container, "EXCEL") ||
      has(child, "Sheet") ||
      SPREADSHEET_FORMAT.test(String(container?.properties?.encodingFormat)));
  const isContainer = (container: GraphNode | undefined, child: GraphNode) =>
    has(container, "dg:DatabaseConnection") || isWorkbook(container, child);
  const parentOf = new Map<string, string>();
  const childrenOf = new Map<string, IdNode[]>();
  for (const node of files) {
    if (repeated.has(node.id)) continue;
    const parent = (containedIn.get(node.id) ?? []).find(
      (id) =>
        id !== node.id &&
        !repeated.has(id) &&
        isContainer(nodeById.get(id), node),
    );
    if (!parent) continue;
    parentOf.set(node.id, parent);
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), node]);
  }

  // The same database connected twice lists the same tables twice under
  // different ids: connections with the same identity are read as one.
  // Workbooks are never merged; each is its own FileObject.
  const canonical = new Map<string, string>();
  const firstWith = new Map<string, string>();
  for (const id of childrenOf.keys()) {
    const node = nodeById.get(id);
    if (!has(node, "dg:DatabaseConnection")) {
      canonical.set(id, id);
      continue;
    }
    const key = connectionIdentity(node);
    if (!firstWith.has(key)) firstWith.set(key, id);
    canonical.set(id, firstWith.get(key) as string);
  }
  const connections = [...firstWith.values()].flatMap((id) => {
    const node = nodeById.get(id);
    return node ? [node] : [];
  });
  const connectionName = connectionNames(connections);
  const severalConnections = connections.length > 1;

  const workbookItems = (book: IdNode): DatasetContentItem[] => {
    const children = (childrenOf.get(book.id) ?? []).map(
      (child): DatasetContentItem => ({
        ...toItem(child),
        kind: "sheet",
        format: "Excel sheet",
        parentName: nameOf(book),
        downloadId: book.id,
        downloadName: nameOf(book),
      }),
    );
    const own = toItem(book);
    const [only] = children;
    // A one-sheet workbook's data is that sheet's data. Only a tabular
    // preview carries over: a PDF or JSON preview would fetch the
    // workbook's original bytes through the sheet.
    if (children.length === 1 && !only.entry && only.summaries.length === 0) {
      const tabular = own.entry?.data.type === "tabular";
      return [
        {
          ...only,
          ...(tabular && {
            entry: own.entry,
            rows: own.rows,
            columns: own.columns,
            previewLimit: own.previewLimit,
          }),
          summaries: own.summaries,
        },
      ];
    }
    const ownData = !!own.entry || own.summaries.length > 0;
    return ownData ? [own, ...children] : children;
  };

  /**
   * A table's identity across copies of one database: its labels and every
   * property but the identifiers (name, schema, …).
   */
  const tableIdentity = connectionIdentity;

  const databaseItems = (group: string): DatasetContentItem[] => {
    const container = nodeById.get(group);
    const parentName =
      severalConnections && container
        ? connectionName.get(container)
        : undefined;
    // Within one connection every table stays its own row. Across copies of
    // the same connection, the n-th table of an identity pairs with the n-th
    // table of that identity in each other copy.
    const copies = new Map<string, DatasetContentItem[]>();
    for (const [member, to] of canonical) {
      if (to !== group) continue;
      const seen = new Map<string, number>();
      for (const child of childrenOf.get(member) ?? []) {
        const identity = tableIdentity(child);
        const occurrence = seen.get(identity) ?? 0;
        seen.set(identity, occurrence + 1);
        const key = JSON.stringify([identity, occurrence]);
        copies.set(key, [
          ...(copies.get(key) ?? []),
          {
            ...toItem(child),
            kind: "table",
            format: "Table",
            parentName,
            downloadId: undefined,
            downloadName: undefined,
          },
        ]);
      }
    }
    // Of repeated copies, the one the profile describes wins.
    return [...copies.values()].map((same) => {
      const best =
        same.find((item) => item.entry) ??
        same.find((item) => item.summaries.length) ??
        same[0];
      const summaries = [
        ...new Map(
          same.flatMap((item) => item.summaries).map((s) => [s.id, s]),
        ).values(),
      ];
      return { ...best, summaries };
    });
  };

  const groupItems = (group: string) => {
    const container = nodeById.get(group);
    if (has(container, "dg:DatabaseConnection")) return databaseItems(group);
    return container?.id ? workbookItems(container as IdNode) : [];
  };

  const emitted = new Set<string>();
  const items: DatasetContentItem[] = [];
  const parents = new Set<string>();
  for (const node of files) {
    const parent = repeated.has(node.id) ? undefined : parentOf.get(node.id);
    const group = parent
      ? canonical.get(parent)
      : childrenOf.has(node.id)
        ? canonical.get(node.id)
        : undefined;
    if (!group) {
      items.push(toItem(node));
      continue;
    }
    parents.add(group);
    if (emitted.has(group)) continue;
    emitted.add(group);
    items.push(...groupItems(group));
  }
  const kinds = new Set(items.map((item) => item.kind));
  return {
    items,
    unlinked: profiling.filter((summary) => !linkedSummaries.has(summary.id)),
    unreadable: items.length === 0 && raw != null && !graph,
    noun: NOUNS[kinds.size === 1 ? [...kinds][0] : "file"],
    sameFormat: new Set(items.map((item) => item.format)).size <= 1,
    severalParents: parents.size > 1,
  };
}
