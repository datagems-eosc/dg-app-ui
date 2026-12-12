import { asRecord, asString } from "@/lib/gatewayError";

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
  const datasetName =
    asString(asRecord(properties?.dataset)?.name)?.trim() ?? "Selected dataset";

  return items.flatMap((item): QueryableTable[] => {
    const id = asString(item.id)?.trim();
    const name = asString(item.name)?.trim();
    if (item.kind !== FILE_OBJECT || id === undefined || name === undefined) {
      return [];
    }
    const base = {
      key: `${datasetId}/${id}`,
      datasetId,
      datasetName,
      fileObjectId: id,
      name,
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
