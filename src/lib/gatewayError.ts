/**
 * User-facing classification of failed Gateway requests, in both formats the
 * Gateway has used (see docs/docs/error-messages.md).
 *
 * Common error format (Gateway v2.0.0 and later): `message` is a string, with
 * `visibility` (`user` or `system`), an optional `causes` list (original
 * failure last) and a top-level `correlationId`. Messages marked `user` are
 * shown; anything else gets the copy for its kind.
 *
 * Old format (kept until production runs v2.0.0): every partner-service
 * failure is HTTP 424, code 104 "error communicating with underpinning
 * service", with the upstream service (`message.source`), its HTTP status
 * (`message.statusCode`, null when it was unreachable), a `correlationId`, and
 * — only when the upstream answered 400 — the upstream body in
 * `message.payload`. That `error` text means nothing to a user, so it is never
 * shown: the message is the in-data service's own payload text, else the copy
 * for its kind.
 *
 * Only the copy carries a reference, the whole `correlationId`, kept apart
 * from the message; messages written for users are shown as they are, with
 * every user message of the body and its correlation ID kept as their chain.
 */

import { ApiErrorMessage } from "./apiErrors";
import { logApiError } from "./logger";

export enum GatewayErrorKind {
  Unavailable = "unavailable",
  Generic = "generic",
}

/**
 * What support needs to trace a failure, and all that is logged. Deliberately
 * no payload or response text: those can echo the user's question.
 */
export interface GatewayErrorDetails {
  readonly kind: GatewayErrorKind;
  readonly status: number | null;
  readonly code: number | null;
  readonly source: string | null;
  readonly upstreamStatus: number | null;
  readonly correlationId: string | null;
}

export interface ErrorChainEntry {
  readonly message: string;
  readonly correlationId?: string;
}

export interface ShownError {
  readonly text: string;
  readonly reference?: string;
  readonly chain?: readonly ErrorChainEntry[];
}

export class GatewayError extends Error {
  readonly details: GatewayErrorDetails;
  readonly reference: string | null;
  readonly chain: readonly ErrorChainEntry[];
  readonly fromService: boolean;

  constructor(
    message: string,
    details: GatewayErrorDetails,
    {
      reference = null,
      chain = [],
      fromService = false,
      ...options
    }: ErrorOptions & {
      reference?: string | null;
      chain?: readonly ErrorChainEntry[];
      fromService?: boolean;
    } = {},
  ) {
    super(message, options);
    this.name = "GatewayError";
    this.details = details;
    this.reference = reference;
    this.chain = chain;
    this.fromService = fromService;
  }

  get kind(): GatewayErrorKind {
    return this.details.kind;
  }

  get correlationId(): string | null {
    return this.details.correlationId;
  }
}

const NO_RESPONSE: GatewayErrorDetails = {
  kind: GatewayErrorKind.Unavailable,
  status: null,
  code: null,
  source: null,
  upstreamStatus: null,
  correlationId: null,
};

const IN_DATA_EXPLORATION = "InDataExploration";

export const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const asNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

export const asString = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

/**
 * The upstream validation body, as in-dataset discovery returns it for an
 * unanswerable question: `{ code: 102, message: [{ Key, Value: string[] }] }`.
 * The Gateway forwards it as a JSON string. Only the `Value` texts are read;
 * the body's own `error` ("validation error") is not user copy.
 */
export const readServiceMessage = (payload: unknown): string | null => {
  let body: unknown = payload;
  if (typeof payload === "string") {
    try {
      body = JSON.parse(payload);
    } catch {
      return null;
    }
  }
  const entries = asRecord(body)?.message;
  if (!Array.isArray(entries)) return null;
  const texts = entries.flatMap((entry) => {
    const values = asRecord(entry)?.Value;
    return Array.isArray(values)
      ? values.map(asString).filter((text): text is string => text !== null)
      : [];
  });
  return texts.length > 0 ? texts.join(" ").trim() : null;
};

const COPY: Record<GatewayErrorKind, ApiErrorMessage> = {
  [GatewayErrorKind.Unavailable]: ApiErrorMessage.GATEWAY_UNAVAILABLE,
  [GatewayErrorKind.Generic]: ApiErrorMessage.GATEWAY_GENERIC,
};

/** First matching rule wins (spec: gateway-error-messages). */
const classify = (
  status: number,
  upstreamStatus: number | null,
): GatewayErrorKind => {
  if (
    (upstreamStatus !== null && upstreamStatus >= 500) ||
    (status === 424 && upstreamStatus === null) ||
    status >= 500
  ) {
    return GatewayErrorKind.Unavailable;
  }
  return GatewayErrorKind.Generic;
};

const shownOrCopy = (
  shownText: string | null,
  details: GatewayErrorDetails,
  chain: readonly ErrorChainEntry[] = [],
): GatewayError =>
  shownText === null
    ? new GatewayError(COPY[details.kind], details, {
        reference: details.correlationId,
      })
    : new GatewayError(shownText, details, { chain, fromService: true });

const shownGatewayError = (err: GatewayError): ShownError => {
  if (err.reference !== null) {
    return { text: err.message, reference: err.reference };
  }
  if (err.chain.length > 0) return { text: err.message, chain: err.chain };
  return { text: err.message };
};

export const ownCopy = (err: unknown, text: string): ShownError => {
  if (!(err instanceof GatewayError)) return { text };
  if (err.fromService) return shownGatewayError(err);
  return err.correlationId === null
    ? { text }
    : { text, reference: err.correlationId };
};

export const shownError = (err: unknown, fallback: string): ShownError =>
  err instanceof GatewayError ? shownGatewayError(err) : { text: fallback };

/**
 * The message of an error entry written for users. Anything not marked
 * `visibility: "user"` (including a missing or unknown value) is `system`
 * and never shown.
 */
const userMessage = (entry: Record<string, unknown> | null): string | null =>
  entry?.visibility === "user" ? asString(entry.message) : null;

const chainEntry = (
  entry: Record<string, unknown> | null,
): ErrorChainEntry | null => {
  const message = userMessage(entry);
  if (message === null) return null;
  const entryCorrelationId = asString(entry?.correlationId);
  return entryCorrelationId === null
    ? { message }
    : { message, correlationId: entryCorrelationId };
};

const userChain = (
  entries: readonly (Record<string, unknown> | null)[],
): ErrorChainEntry[] =>
  entries
    .map(chainEntry)
    .filter((entry): entry is ErrorChainEntry => entry !== null)
    .filter(
      (entry, index, all) =>
        all.findIndex((other) => other.message === entry.message) === index,
    );

/**
 * Kinds for the common format. `original` is the last cause; `statusCode` -1
 * means it did not answer.
 */
const classifyCommon = (
  status: number,
  original: Record<string, unknown> | null,
): GatewayErrorKind => {
  const upstreamStatus = asNumber(original?.statusCode);
  if (
    status >= 500 ||
    (status === 424 &&
      original !== null &&
      (original.visibility !== "user" ||
        upstreamStatus === -1 ||
        (upstreamStatus !== null && upstreamStatus >= 500)))
  ) {
    return GatewayErrorKind.Unavailable;
  }
  return GatewayErrorKind.Generic;
};

/**
 * The common error format (Gateway v2.0.0, `dg-feature-tracking#9`):
 * `{ source, code, visibility, message, context?, correlationId?, causes? }`.
 * `causes` runs from the nearest service to the original failure. The shown
 * text is the last cause written for users; otherwise the Gateway's own
 * message when it is written for users, which over forwarded causes is its
 * fixed wrapper; else the copy for the kind with the top-level correlation
 * ID. The chain is every message
 * written for users with its own correlation ID, top level first, each text
 * once. Cause sources, codes and `context` are never shown.
 */
const fromCommonBody = (
  status: number,
  body: Record<string, unknown>,
): GatewayError => {
  const causes = Array.isArray(body.causes) ? body.causes.map(asRecord) : [];
  const original = causes.at(-1) ?? null;
  const correlationId = asString(body.correlationId);
  const kind = classifyCommon(status, original);
  const shownText =
    causes.map(userMessage).findLast((text): text is string => text !== null) ??
    userMessage(body);
  const chain = userChain([body, ...causes]);

  return shownOrCopy(
    shownText,
    {
      kind,
      status,
      code: asNumber(body.code),
      source: asString(original?.source),
      upstreamStatus: asNumber(original?.statusCode),
      correlationId,
    },
    chain,
  );
};

/**
 * Reads a failed response's body in either Gateway format: a string `message`
 * is the common error format; anything else (the old body, whose `message` is
 * an object, or no readable body) is read as before.
 */
export function gatewayErrorFromResponse(
  status: number,
  body: unknown,
): GatewayError {
  const record = asRecord(body);
  if (typeof record?.message === "string") {
    return fromCommonBody(status, record);
  }
  const detail = asRecord(record?.message);
  const source = asString(detail?.source);
  const upstreamStatus = asNumber(detail?.statusCode);
  const correlationId = asString(detail?.correlationId);

  const kind = classify(status, upstreamStatus);
  const serviceText =
    source === IN_DATA_EXPLORATION &&
    (upstreamStatus === 400 || upstreamStatus === 422)
      ? readServiceMessage(detail?.payload)
      : null;

  return shownOrCopy(serviceText, {
    kind,
    status,
    code: asNumber(record?.code),
    source,
    upstreamStatus,
    correlationId,
  });
}

const ANSWERED = 200;

export function gatewayErrorFromAnswer(errors: unknown): GatewayError | null {
  if (!Array.isArray(errors)) return null;
  const read = errors
    .map(asRecord)
    .filter((entry) => entry !== null)
    .map((entry) => fromCommonBody(ANSWERED, entry));
  return (
    read.find((error) => error.fromService) ??
    read.find((error) => error.reference !== null) ??
    read[0] ??
    null
  );
}

/**
 * True when a validation error names the `DataLocations` field: in
 * `context.errors[].field` (common format) or `message[].Key` (old format).
 * The field string is the same key in both.
 */
export const namesDataLocations = (body: unknown): boolean => {
  const record = asRecord(body);
  const errors = asRecord(record?.context)?.errors;
  const fields = [
    ...(Array.isArray(errors) ? errors.map((e) => asRecord(e)?.field) : []),
    ...(Array.isArray(record?.message)
      ? record.message.map((e) => asRecord(e)?.Key)
      : []),
  ];
  return fields.some(
    (field) => typeof field === "string" && field.includes("DataLocations"),
  );
};

/**
 * Builds the error for a request that got no response (network failure or
 * timeout). The cause is kept on the error; its text is never shown.
 */
export const gatewayErrorFromNetworkFailure = (cause: unknown): GatewayError =>
  new GatewayError(COPY[GatewayErrorKind.Unavailable], NO_RESPONSE, { cause });

/**
 * True for the error kinds `fetch` rejects with when no response arrives: a
 * `TypeError` on a network failure and a `TimeoutError` on a signal timeout.
 * A local `AbortError` is a cancellation, not a failure. Any code can throw a
 * `TypeError`, so pair this with `isFetchRejection` to know `fetch` threw it.
 */
export const isNetworkFailure = (
  error: unknown,
): error is TypeError | DOMException =>
  error instanceof TypeError ||
  (error instanceof DOMException && error.name === "TimeoutError");

/** Tolerates a missing or non-JSON body. */
export async function readGatewayError(
  response: Response,
): Promise<GatewayError> {
  const body: unknown = await response.json().catch(() => undefined);
  return gatewayErrorFromResponse(response.status, body);
}

/**
 * Logs a classified failure and returns it for throwing. The logged error is a
 * fixed label, not `error.message`: the shown text can be the service's own
 * message, which can quote the user's question.
 */
export const reportGatewayError = (
  operation: string,
  error: GatewayError,
  context?: Record<string, unknown>,
): GatewayError => {
  logApiError(operation, `Gateway request failed (${error.kind})`, {
    ...error.details,
    ...context,
  });
  return error;
};
