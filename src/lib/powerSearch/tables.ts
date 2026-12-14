import { asRecord, asString } from "@/lib/gatewayError";
import type { ColumnUse } from "./sqlColumns";

/**
 * A table a power user can bind a SQL name to: a CSV file or a database table
 * of a selected dataset, read from `GET /dataset/{id}/properties`
 * (`DeconstructedDatasetAnalyticalPattern`, dg-app-api `60fecca`).
 */
export interface QueryableTable {
  /** `datasetId/fileObjectId`, unique across the selected datasets. */
  key: string;
  datasetId: string;
  datasetName: string;
  fileObjectId: string;
  name: string;
  kind: "csv" | "database";
  /** Case-preserving SQL names, ending with the preferred name for insertion. */
  sqlNames: string[];
  /**
   * Column names from the profile's record-set fields sourced from this
   * table, in profile order; null when the profile does not say.
   */
  columns: string[] | null;
  /** Required by the Gateway for a database table until DMM adds it at runtime. */
  databaseConnectionId?: string;
}

const FILE_OBJECT = 1;
const DATABASE_CONNECTION = 3;

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

const unique = (values: string[]) => [...new Set(values)];

/** Column names per file-object id, from `recordSets[].fields[]`. */
function columnsBySource(recordSets: unknown): Map<string, Set<string>> {
  const columns = new Map<string, Set<string>>();
  if (!Array.isArray(recordSets)) return columns;
  for (const recordSet of recordSets) {
    const fields = asRecord(recordSet)?.fields;
    if (!Array.isArray(fields)) continue;
    for (const field of fields.map(asRecord)) {
      const name = asString(field?.name);
      if (!name?.trim()) continue;
      for (const source of strings(field?.sources)) {
        const id = source.trim();
        columns.set(id, (columns.get(id) ?? new Set()).add(name));
      }
    }
  }
  return columns;
}

export function decodeQueryableTables(
  datasetId: string,
  body: unknown,
): QueryableTable[] {
  const properties = asRecord(body);
  const distributions = properties?.distributions;
  if (!Array.isArray(distributions)) return [];

  const items = distributions.map(asRecord).filter((item) => item !== null);
  const connections = new Set(
    items
      .filter((item) => item.kind === DATABASE_CONNECTION)
      .map((item) => asString(item.id)?.trim())
      .filter((id) => id !== undefined),
  );
  const columns = columnsBySource(properties?.recordSets);
  const datasetName =
    asString(asRecord(properties?.dataset)?.name)?.trim() ?? "Selected dataset";

  return items.flatMap((item): QueryableTable[] => {
    const id = asString(item.id)?.trim();
    const name = asString(item.name)?.trim();
    if (item.kind !== FILE_OBJECT || id === undefined || name === undefined) {
      return [];
    }
    const sourced = columns.get(id);
    const base = {
      key: `${datasetId}/${id}`,
      datasetId,
      datasetName,
      fileObjectId: id,
      name,
      columns: sourced ? [...sourced] : null,
    };

    if (asString(item.encodingFormat)?.trim().toLowerCase() === "text/csv") {
      return [
        {
          ...base,
          kind: "csv",
          sqlNames: unique([name, name.replace(/\.csv$/i, "") || name]),
        },
      ];
    }

    if (strings(item.labels).includes("Table")) {
      const parents = strings(item.containedIn).filter((parent) =>
        connections.has(parent),
      );
      if (parents.length !== 1) return [];
      return [
        {
          ...base,
          kind: "database",
          sqlNames: [name],
          databaseConnectionId: parents[0],
        },
      ];
    }
    return [];
  });
}

/** Whether the columns include the used one: unquoted in any case, quoted exactly. */
export function hasColumn(
  columns: readonly string[],
  { name, quoted }: ColumnUse,
): boolean {
  return quoted
    ? columns.includes(name)
    : columns.some((column) => column.toLowerCase() === name.toLowerCase());
}

/**
 * The used columns a column list lacks: unquoted names match in any case,
 * quoted names exactly; each once, in first-use order. Null when the columns
 * are unknown or no column is used.
 */
export function missingColumns(
  columns: readonly string[] | null,
  uses: readonly ColumnUse[],
): string[] | null {
  if (columns === null || uses.length === 0) return null;
  const exact = new Set(columns);
  const folded = new Set(columns.map((column) => column.toLowerCase()));
  const missing = new Map<string, string>();
  for (const { name, quoted } of uses) {
    const key = quoted ? name : name.toLowerCase();
    if (!(quoted ? exact : folded).has(key) && !missing.has(key)) {
      missing.set(key, name);
    }
  }
  return [...missing.values()];
}

/**
 * Whether the table has every column the SQL uses from it (see
 * `missingColumns`). Null when that is unknown.
 */
export function tableFit(
  table: QueryableTable,
  uses: readonly ColumnUse[],
): { fits: boolean; missing: string[] } | null {
  const missing = missingColumns(table.columns, uses);
  return missing === null ? null : { fits: missing.length === 0, missing };
}
