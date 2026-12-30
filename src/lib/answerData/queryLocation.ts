/**
 * The single place that decides a answer's query location. Today
 * it reads the temporary SQL adapter only; a structured location from the
 * service replaces it here without changing the map.
 */
import type { TablePart } from "@/types/chat";
import { extractQueryLocationFromSql } from "./sqlQueryLocation";

export interface QueryLocation {
  latitude: number;
  longitude: number;
  /** Where the location was read from; only the temporary SQL reader today. */
  source: "sql";
}

export function resolveQueryLocation(
  part: Pick<TablePart, "sqlQuery">,
): QueryLocation | null {
  return extractQueryLocationFromSql(part.sqlQuery);
}
