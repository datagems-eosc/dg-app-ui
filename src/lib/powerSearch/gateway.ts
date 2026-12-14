/**
 * Power-user SQL: Gateway adapter over an injected transport (the `useApi`
 * request with token and `/gw/api` prefix). Endpoints from dg-app-api
 * `60fecca`/`3b50041`; shapes checked on dev on 11 November and 8 December 2026.
 *
 *  - `GET /principal/me?f=permissions`: global `PowerSearchDataset` (admin).
 *  - `GET /dataset/{id}?f=permissions.powerSearchDataset`: context grant; null
 *    for an admin, whose grant is global.
 *  - `GET /dataset/{id}/properties`: distributions to bind tables to, and the
 *    record-set fields that name their columns. Never projects `contentUrl`:
 *    on a database connection it is the connection.
 *  - `POST /search/ad-hoc/evaluate`: runs `{ query, arguments }`.
 *  - `GET /search/ad-hoc/{id}/preview/{lines}`: CSV text as a JSON string.
 *  - `GET /storage/download/ad-hoc-query/{id}`: the CSV.
 *
 * One transport call per operation. The transport renews an expired token and
 * sends the call again once (`useApi`); a 401 left after that is handed back.
 */

import { buildFieldQuery } from "@/lib/datasetPermissions/gateway";
import {
  asRecord,
  asString,
  type ErrorChainEntry,
  gatewayErrorFromResponse,
  readServiceMessage,
  reportGatewayError,
} from "@/lib/gatewayError";
import { type CsvTable, parseCsv } from "./csv";
import type { EvaluateRequest } from "./sqlBinding";
import { decodeQueryableTables, type QueryableTable } from "./tables";

export type PowerSearchTransport = (
  path: string,
  init: RequestInit,
) => Promise<Response>;

export type AccessAnswer = "granted" | "not-granted" | "unknown";

export type EvaluateOutcome =
  | { kind: "ran"; id: string }
  | { kind: "refused" }
  | { kind: "signed-out" }
  | {
      kind: "failed";
      reason: string | null;
      reference: string | null;
      genericReason?: boolean;
      chain?: readonly ErrorChainEntry[];
    };

export type PreviewOutcome =
  | { kind: "read"; table: CsvTable }
  | { kind: "failed" };

export type TablesOutcome =
  | { kind: "read"; tables: QueryableTable[] }
  | { kind: "failed" };

export interface PowerSearchGateway {
  readGlobalAccess(signal?: AbortSignal): Promise<AccessAnswer>;
  readDatasetAccess(
    datasetId: string,
    signal?: AbortSignal,
  ): Promise<AccessAnswer>;
  readTables(datasetId: string, signal?: AbortSignal): Promise<TablesOutcome>;
  evaluate(
    request: EvaluateRequest,
    signal?: AbortSignal,
  ): Promise<EvaluateOutcome>;
  preview(
    runId: string,
    lines: number,
    signal?: AbortSignal,
  ): Promise<PreviewOutcome>;
  download(runId: string, signal?: AbortSignal): Promise<Blob>;
}

const PERMISSION = "powersearchdataset";

const PROPERTY_FIELDS = [
  "dataset.name",
  ...["id", "kind", "labels", "name", "encodingFormat", "containedIn"].map(
    (field) => `distributions.${field}`,
  ),
  "recordSets.fields.name",
  "recordSets.fields.sources",
];

const holdsPowerSearch = (permissions: unknown): boolean =>
  Array.isArray(permissions) &&
  permissions.some(
    (name) => typeof name === "string" && name.toLowerCase() === PERMISSION,
  );

const REASON_LENGTH = 300;

const userMessage = (value: unknown): string | null => {
  const item = asRecord(value);
  return item?.visibility === "user"
    ? (asString(item.message)?.trim() ?? null)
    : null;
};

const parsedJson = (value: unknown): unknown => {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/**
 * What a failed run may tell the user. Only text a service marked for users
 * is shown; anything else, which can hold internal detail, is dropped.
 *
 * - Common error format (Gateway `main`, `ErrorHandlingMiddleware.cs`): the
 *   last cause with `visibility: "user"`, else the outer message when it is
 *   for users. An outer message over causes that are all `system` is the
 *   Gateway's fixed wrapper for a failed platform service: `generic`.
 * - Legacy Gateway format: `message.payload` holds
 *   the upstream body, kept only as a user-facing error object or a
 *   validation body.
 */
interface FailureReason {
  text: string;
  generic: boolean;
}

const specific = (text: string | null): FailureReason | null =>
  text === null ? null : { text, generic: false };

function failureReason(body: unknown): FailureReason | null {
  const outer = asRecord(body);
  if (outer === null) return null;
  const legacy = asRecord(outer.message);
  if (legacy !== null) {
    const payload = asRecord(parsedJson(legacy.payload));
    return specific(
      userMessage(payload) ??
        (payload?.code === 102 ? readServiceMessage(payload) : null),
    );
  }

  const causes = Array.isArray(outer.causes) ? outer.causes : [];
  const causeText = causes
    .map(userMessage)
    .findLast((message): message is string => message !== null);
  if (causeText !== undefined) return specific(causeText);
  const outerText = userMessage(outer);
  return outerText === null
    ? null
    : { text: outerText, generic: causes.length > 0 };
}

/** Forbidden: 403, or 401 with code 101 (still thrown as 401 at many sites). */
const isRefusal = (status: number, body: unknown) =>
  status === 403 || (status === 401 && Number(asRecord(body)?.code) === 101);

function previewCsv(body: string): string {
  // Dev can wrap the entire CSV, including its line breaks, in another JSON string.
  if (body.startsWith('"') && !/[\r\n]/.test(body)) {
    try {
      const decoded: unknown = JSON.parse(body);
      if (typeof decoded === "string" && /[\r\n]/.test(decoded)) return decoded;
    } catch {
      // A quoted CSV header can also start with a double quote.
    }
  }
  return body;
}

export function createPowerSearchGateway(
  transport: PowerSearchTransport,
): PowerSearchGateway {
  const readJson = async (path: string, signal?: AbortSignal) => {
    try {
      const response = await transport(path, { method: "GET", signal });
      if (!response.ok) return { ok: false as const };
      return { ok: true as const, body: (await response.json()) as unknown };
    } catch (error) {
      if (signal?.aborted) throw error;
      return { ok: false as const };
    }
  };

  const readAccess = async (path: string, signal?: AbortSignal) => {
    const result = await readJson(path, signal);
    const body = result.ok ? asRecord(result.body) : null;
    if (body === null) return "unknown";
    return holdsPowerSearch(body.permissions) ? "granted" : "not-granted";
  };

  return {
    readGlobalAccess: (signal) =>
      readAccess(`/principal/me${buildFieldQuery(["permissions"])}`, signal),

    readDatasetAccess: (datasetId, signal) =>
      readAccess(
        `/dataset/${encodeURIComponent(datasetId)}${buildFieldQuery([
          "id",
          "permissions.powerSearchDataset",
        ])}`,
        signal,
      ),

    async readTables(datasetId, signal) {
      const result = await readJson(
        `/dataset/${encodeURIComponent(datasetId)}/properties${buildFieldQuery(PROPERTY_FIELDS)}`,
        signal,
      );
      const body = result.ok ? asRecord(result.body) : null;
      return Array.isArray(body?.distributions)
        ? {
            kind: "read",
            tables: decodeQueryableTables(datasetId, body),
          }
        : { kind: "failed" };
    },

    async evaluate(request, signal) {
      let response: Response;
      try {
        response = await transport(
          `/search/ad-hoc/evaluate${buildFieldQuery(["id"])}`,
          { method: "POST", body: JSON.stringify(request), signal },
        );
      } catch (error) {
        if (signal?.aborted) throw error;
        return {
          kind: "failed",
          reason: null,
          reference: null,
          genericReason: false,
          chain: [],
        };
      }
      const body: unknown = await response.json().catch(() => undefined);
      if (isRefusal(response.status, body)) return { kind: "refused" };
      if (response.status === 401) return { kind: "signed-out" };
      const id = asString(asRecord(body)?.id)?.trim();
      if (response.ok && id !== undefined) return { kind: "ran", id };

      const errorBody = response.ok ? undefined : body;
      const error = gatewayErrorFromResponse(response.status, errorBody);
      const reference =
        asString(asRecord(errorBody)?.correlationId)?.trim() ??
        error.correlationId?.trim() ??
        null;
      reportGatewayError("evaluatePowerSearch", error, {
        correlationId: reference,
      });
      const reason = failureReason(errorBody);
      return {
        kind: "failed",
        reason: reason?.text.slice(0, REASON_LENGTH) ?? null,
        reference,
        genericReason: reason?.generic ?? false,
        chain: error.chain,
      };
    },

    async preview(runId, lines, signal) {
      const result = await readJson(
        `/search/ad-hoc/${encodeURIComponent(runId)}/preview/${lines}`,
        signal,
      );
      return result.ok && typeof result.body === "string"
        ? { kind: "read", table: parseCsv(previewCsv(result.body)) }
        : { kind: "failed" };
    },

    async download(runId, signal) {
      const response = await transport(
        `/storage/download/ad-hoc-query/${encodeURIComponent(runId)}`,
        { method: "GET", signal },
      );
      if (!response.ok) throw new Error("Download failed");
      return response.blob();
    },
  };
}
