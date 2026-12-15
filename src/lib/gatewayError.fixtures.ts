/**
 * Old format (before Gateway v2.0.0; production until its update).
 * Failure bodies as recorded from the Gateway, which wraps every upstream
 * failure as HTTP 424, code 104 "error communicating with underpinning
 * service" (its ErrorHandlingMiddleware) and copies the upstream body into
 * `message.payload` only when the upstream answered 400.
 */

const RAW_GATEWAY_TEXT = "error communicating with underpinning service";
export const CORRELATION_ID = "50c7a41b-757f-440d-a4e8-eef5be144cb2";

export const upstreamFailureBody = (
  statusCode: number | null,
  source = "InDataExploration",
  payload: unknown = null,
) => ({
  code: 104,
  error: RAW_GATEWAY_TEXT,
  message: { statusCode, source, correlationId: CORRELATION_ID, payload },
});

/*
 * Common error format (Gateway v2.0.0, `dg-feature-tracking#9`). Shapes and
 * texts match bodies captured from the dev Gateway on 2026-12-09 (400/102,
 * 404/113, 424/104 with an in-dataset-discovery cause). Null fields are
 * omitted, as the Gateway does. Dev repeats the top-level correlationId on each
 * cause; the fixtures give causes their own id so tests can tell them apart.
 */

export const GATEWAY_UPSTREAM_FAILED =
  "The request could not be completed because a platform service failed.";
export const QUESTION_UNANSWERABLE =
  "The question cannot be answered from this dataset.";
export const CAUSE_CORRELATION_ID = "aaaaaaaa-0000-0000-0000-000000000000";

/** Top level of a common-format body; defaults to the Gateway's 424/104. */
export const commonErrorBody = (fields: Record<string, unknown> = {}) => ({
  source: "dg-app-api",
  code: 104,
  visibility: "user",
  message: GATEWAY_UPSTREAM_FAILED,
  correlationId: CORRELATION_ID,
  ...fields,
});

export const systemErrorBody = () =>
  commonErrorBody({
    code: 100,
    visibility: "system",
    message: "an unexpected system error occured",
  });

/** A cause forwarded from a service on the format; defaults to unanswerable. */
export const serviceCause = (fields: Record<string, unknown> = {}) => ({
  statusCode: 400,
  source: "in-dataset-discovery",
  code: "QUESTION_UNANSWERABLE",
  visibility: "user",
  message: QUESTION_UNANSWERABLE,
  correlationId: CAUSE_CORRELATION_ID,
  ...fields,
});

/** The cause the Gateway writes for a service outside the format (-1: no answer). */
export const upstreamErrorCause = (
  statusCode: number,
  source = "InDataExploration",
) => ({
  statusCode,
  source,
  code: "UPSTREAM_ERROR",
  visibility: "system",
  message: `The ${source} service returned an error response with status code ${statusCode}.`,
});
