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
  /** Lower-cased names the SQL may use for this table, matched exactly. */
  sqlNames: string[];
  /** Required by the Gateway for a database table until DMM adds it at runtime. */
  databaseConnectionId?: string;
}

const FILE_OBJECT = 1;
const DATABASE_CONNECTION = 3;

type Distribution = {
  id?: unknown;
  kind?: unknown;
  labels?: unknown;
  name?: unknown;
  encodingFormat?: unknown;
  containedIn?: unknown;
};

const text = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

const unique = (values: string[]) => [...new Set(values)];

export function decodeQueryableTables(
  datasetId: string,
  body: unknown,
): QueryableTable[] {
  const properties = record(body);
  const distributions = properties?.distributions;
  if (!Array.isArray(distributions)) return [];

  const items = distributions.map(
    (item) => (record(item) ?? {}) as Distribution,
  );
  const connections = new Set(
    items
      .filter((item) => item.kind === DATABASE_CONNECTION)
      .map((item) => text(item.id))
      .filter((id): id is string => id !== null),
  );
  const datasetName =
    text(record(properties?.dataset)?.name) ?? "Selected dataset";

  return items.flatMap((item): QueryableTable[] => {
    const id = text(item.id);
    const name = text(item.name);
    if (item.kind !== FILE_OBJECT || id === null || name === null) return [];
    const base = {
      key: `${datasetId}/${id}`,
      datasetId,
      datasetName,
      fileObjectId: id,
      name,
    };

    if (text(item.encodingFormat)?.toLowerCase() === "text/csv") {
      const lower = name.toLowerCase();
      return [
        {
          ...base,
          kind: "csv",
          sqlNames: unique([lower, lower.replace(/\.csv$/, "")]),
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
          sqlNames: [name.toLowerCase()],
          databaseConnectionId: parents[0],
        },
      ];
    }
    return [];
  });
}
