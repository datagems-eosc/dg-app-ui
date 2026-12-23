import { describe, expect, it } from "vitest";
import {
  GatewayError,
  GatewayErrorKind,
  gatewayErrorFromAnswer,
  gatewayErrorFromNetworkFailure,
  gatewayErrorFromResponse,
  namesDataLocations,
  ownCopy,
  shownError,
} from "./gatewayError";
import {
  CAUSE_CORRELATION_ID,
  CORRELATION_ID,
  commonErrorBody,
  GATEWAY_UPSTREAM_FAILED,
  QUESTION_UNANSWERABLE,
  serviceCause,
  systemErrorBody,
  upstreamErrorCause,
  upstreamFailureBody as upstreamFailure,
} from "./gatewayError.fixtures";

const UNANSWERABLE_PAYLOAD = JSON.stringify({
  code: 102,
  error: "validation error",
  message: [
    {
      Key: "question",
      Value: ["The question cannot be answered from this dataset."],
    },
  ],
});

describe("gatewayErrorFromResponse", () => {
  it.each([
    ["400 with the payload as a JSON string", 400, UNANSWERABLE_PAYLOAD],
    ["422 with a payload", 422, UNANSWERABLE_PAYLOAD],
    [
      "400 with the payload as an object",
      400,
      JSON.parse(UNANSWERABLE_PAYLOAD),
    ],
  ])(
    "shows the service's own message for an unanswerable question (%s)",
    (_, upstream, payload) => {
      const error = gatewayErrorFromResponse(
        424,
        upstreamFailure(upstream, "InDataExploration", payload),
      );

      expect(error).toBeInstanceOf(GatewayError);
      expect(error.kind).toBe(GatewayErrorKind.Generic);
      expect(error.message).toBe(
        "The question cannot be answered from this dataset.",
      );
      expect(error.message).not.toContain("underpinning service");
    },
  );

  it.each([
    ["422 without a payload", upstreamFailure(422)],
    [
      "400 with a payload that is not JSON",
      upstreamFailure(400, undefined, "{"),
    ],
    [
      "400 with a payload without messages",
      upstreamFailure(400, undefined, JSON.stringify({ code: 102 })),
    ],
  ])(
    "uses the generic copy when the service gave no readable message (%s)",
    (_, body) => {
      const error = gatewayErrorFromResponse(424, body);

      expect(error.kind).toBe(GatewayErrorKind.Generic);
      expect(error.message).toBe("Something went wrong.");
      expect(error.reference).toBe(CORRELATION_ID);
    },
  );

  it.each([
    ["an upstream 500", 424, upstreamFailure(500)],
    [
      "an upstream 503 from another service",
      424,
      upstreamFailure(503, "DataManagement"),
    ],
    ["an unreachable upstream (null status)", 424, upstreamFailure(null)],
    [
      "a Gateway 500",
      500,
      {
        code: 101,
        error: "internal",
        message: { correlationId: CORRELATION_ID },
      },
    ],
  ])("uses the unavailable copy for %s", (_, status, body) => {
    const error = gatewayErrorFromResponse(status, body);

    expect(error.kind).toBe(GatewayErrorKind.Unavailable);
    expect(error.message).toBe("The service is temporarily unavailable.");
    expect(error.reference).toBe(CORRELATION_ID);
  });

  it.each([
    [
      "a Gateway 4xx of its own",
      400,
      {
        code: 102,
        error: "validation error",
        message: { correlationId: CORRELATION_ID },
      },
    ],
    [
      "an upstream 4xx from another service",
      424,
      upstreamFailure(400, "CrossDatasetDiscovery", UNANSWERABLE_PAYLOAD),
    ],
  ])("uses the generic copy for %s", (_, status, body) => {
    const error = gatewayErrorFromResponse(status, body);

    expect(error.kind).toBe(GatewayErrorKind.Generic);
    expect(error.message).toBe("Something went wrong.");
    expect(error.reference).toBe(CORRELATION_ID);
    expect(error.message).not.toContain("validation error");
    expect(error.message).not.toContain("cannot be answered");
  });

  it.each([
    ["a body that is not a Gateway error", 403, "Forbidden"],
    ["an empty body", 404, {}],
    ["no body", 409, undefined],
  ])("uses the generic copy without a reference for %s", (_, status, body) => {
    const error = gatewayErrorFromResponse(status, body);

    expect(error.kind).toBe(GatewayErrorKind.Generic);
    expect(error.message).toBe("Something went wrong.");
  });

  it("keeps the classification details for logging", () => {
    const error = gatewayErrorFromResponse(424, upstreamFailure(422));

    expect(error.details).toMatchObject({
      status: 424,
      code: 104,
      source: "InDataExploration",
      upstreamStatus: 422,
      correlationId: CORRELATION_ID,
    });
  });
});

describe("gatewayErrorFromNetworkFailure", () => {
  it.each([
    ["a network error", new TypeError("Failed to fetch")],
    ["a timeout", new DOMException("signal timed out", "TimeoutError")],
  ])("uses the unavailable copy without a reference for %s", (_, cause) => {
    const error = gatewayErrorFromNetworkFailure(cause);

    expect(error).toBeInstanceOf(GatewayError);
    expect(error.kind).toBe(GatewayErrorKind.Unavailable);
    expect(error.details.status).toBeNull();
    expect(error.message).toBe("The service is temporarily unavailable.");
    expect(error.reference).toBeNull();
  });
});

describe("ownCopy", () => {
  it("shows the Gateway's message for users and its chain over the screen's text", () => {
    expect(
      ownCopy(
        gatewayErrorFromResponse(
          424,
          commonErrorBody({ causes: [upstreamErrorCause(500)] }),
        ),
        "Couldn't load more datasets.",
      ),
    ).toEqual({
      text: GATEWAY_UPSTREAM_FAILED,
      chain: [
        { message: GATEWAY_UPSTREAM_FAILED, correlationId: CORRELATION_ID },
      ],
    });
  });

  it("keeps the screen's text and adds the whole reference when nothing is written for users", () => {
    expect(
      ownCopy(
        gatewayErrorFromResponse(
          500,
          commonErrorBody({
            code: 100,
            visibility: "system",
            message: "an unexpected system error occured",
          }),
        ),
        "Couldn't load more datasets.",
      ),
    ).toEqual({
      text: "Couldn't load more datasets.",
      reference: CORRELATION_ID,
    });
  });

  it("shows only the screen's text when there is no reference", () => {
    expect(
      ownCopy(
        gatewayErrorFromNetworkFailure(new TypeError("offline")),
        "Couldn't load more datasets.",
      ),
    ).toEqual({ text: "Couldn't load more datasets." });
    expect(ownCopy(new Error("boom"), "Couldn't load more datasets.")).toEqual({
      text: "Couldn't load more datasets.",
    });
  });
});

describe("shownError", () => {
  it("returns the classified copy and its reference for a Gateway failure", () => {
    expect(
      shownError(
        gatewayErrorFromResponse(424, upstreamFailure(503, "DataManagement")),
        "Fallback.",
      ),
    ).toEqual({
      text: "The service is temporarily unavailable.",
      reference: CORRELATION_ID,
    });
  });

  it("keeps a single user message as a chain of one, with its reference", () => {
    expect(
      shownError(
        gatewayErrorFromResponse(
          424,
          commonErrorBody({
            visibility: "system",
            causes: [serviceCause()],
          }),
        ),
        "Fallback.",
      ),
    ).toEqual({
      text: QUESTION_UNANSWERABLE,
      chain: [
        { message: QUESTION_UNANSWERABLE, correlationId: CAUSE_CORRELATION_ID },
      ],
    });
  });

  it("returns the chain of user messages when there is more than one", () => {
    expect(
      shownError(
        gatewayErrorFromResponse(
          424,
          commonErrorBody({ causes: [serviceCause()] }),
        ),
        "Fallback.",
      ),
    ).toEqual({
      text: QUESTION_UNANSWERABLE,
      chain: [
        { message: GATEWAY_UPSTREAM_FAILED, correlationId: CORRELATION_ID },
        { message: QUESTION_UNANSWERABLE, correlationId: CAUSE_CORRELATION_ID },
      ],
    });
  });

  it("returns the fallback for any other error, so its own text is never shown", () => {
    expect(shownError(new Error("S3 bucket dg-staging"), "Fallback.")).toEqual({
      text: "Fallback.",
    });
    expect(shownError("boom", "Fallback.")).toEqual({ text: "Fallback." });
    expect(shownError(undefined, "Fallback.")).toEqual({ text: "Fallback." });
  });
});

describe("gatewayErrorFromResponse with the common error format", () => {
  it("shows the Gateway's own user message when nothing was forwarded", () => {
    const error = gatewayErrorFromResponse(
      404,
      commonErrorBody({
        code: 113,
        message:
          "Item 00000000-0000-4000-8000-000000000000 of type Dataset not found",
      }),
    );

    expect(error).toBeInstanceOf(GatewayError);
    expect(error.message).toBe(
      "Item 00000000-0000-4000-8000-000000000000 of type Dataset not found",
    );
    expect(error.chain).toEqual([
      {
        message:
          "Item 00000000-0000-4000-8000-000000000000 of type Dataset not found",
        correlationId: CORRELATION_ID,
      },
    ]);
  });

  it("shows the message of a forwarded user cause, never its source", () => {
    const error = gatewayErrorFromResponse(
      424,
      commonErrorBody({ causes: [serviceCause()] }),
    );

    expect(error.message).toBe(QUESTION_UNANSWERABLE);
    expect(error.message).not.toContain("in-dataset-discovery");
  });

  it("shows the last user-visible cause", () => {
    const error = gatewayErrorFromResponse(
      424,
      commonErrorBody({
        causes: [
          serviceCause({ message: "Dataset search failed." }),
          serviceCause({ message: "The dataset is still being profiled." }),
        ],
      }),
    );

    expect(error.message).toBe("The dataset is still being profiled.");
  });

  it("shows a user cause that comes before a system cause", () => {
    const error = gatewayErrorFromResponse(
      424,
      commonErrorBody({
        causes: [
          serviceCause(),
          serviceCause({
            visibility: "system",
            message: "connection refused to db-7",
          }),
        ],
      }),
    );

    expect(error.message).toBe(QUESTION_UNANSWERABLE);
  });

  it("keeps the user-visible messages and their correlation IDs as a chain, top level first, without system ones", () => {
    const error = gatewayErrorFromResponse(
      424,
      commonErrorBody({
        causes: [
          serviceCause({
            message: "Dataset search failed.",
            correlationId: "bbbbbbbb-0000-0000-0000-000000000000",
          }),
          serviceCause({
            visibility: "system",
            message: "connection refused to db-7",
          }),
          serviceCause({
            message: "The dataset is still being profiled.",
            correlationId: undefined,
          }),
        ],
      }),
    );

    expect(error.chain).toEqual([
      { message: GATEWAY_UPSTREAM_FAILED, correlationId: CORRELATION_ID },
      {
        message: "Dataset search failed.",
        correlationId: "bbbbbbbb-0000-0000-0000-000000000000",
      },
      { message: "The dataset is still being profiled." },
    ]);
  });

  it("keeps a repeated message once in the chain", () => {
    const error = gatewayErrorFromResponse(
      424,
      commonErrorBody({
        message: QUESTION_UNANSWERABLE,
        causes: [serviceCause(), serviceCause()],
      }),
    );

    expect(error.chain).toEqual([
      { message: QUESTION_UNANSWERABLE, correlationId: CORRELATION_ID },
    ]);
  });

  it("keeps no chain on fixed copy", () => {
    const error = gatewayErrorFromResponse(
      424,
      commonErrorBody({
        visibility: "system",
        causes: [upstreamErrorCause(503)],
      }),
    );

    expect(error.chain).toEqual([]);
  });

  it("skips a user cause without a readable message", () => {
    const error = gatewayErrorFromResponse(
      424,
      commonErrorBody({
        causes: [serviceCause({ message: "  " }), serviceCause({ message: 7 })],
      }),
    );

    expect(error.message).toBe(GATEWAY_UPSTREAM_FAILED);
  });

  it("shows the Gateway's own message with its reference when no cause is written for users", () => {
    const error = gatewayErrorFromResponse(
      424,
      commonErrorBody({ causes: [upstreamErrorCause(503)] }),
    );

    expect(error.message).toBe(GATEWAY_UPSTREAM_FAILED);
    expect(error.kind).toBe(GatewayErrorKind.Unavailable);
    expect(error.chain).toEqual([
      { message: GATEWAY_UPSTREAM_FAILED, correlationId: CORRELATION_ID },
    ]);
  });

  it("shows the validation message, not the fields", () => {
    const error = gatewayErrorFromResponse(
      400,
      commonErrorBody({
        code: 102,
        message: "The request is not valid.",
        context: {
          errors: [
            { field: "Page", message: "paging not supported without ordering" },
          ],
        },
      }),
    );

    expect(error.message).toBe("The request is not valid.");
    expect(error.message).not.toContain("paging");
  });

  it.each([
    [
      "a system error",
      500,
      {
        code: 100,
        visibility: "system",
        message: "an unexpected system error occured",
      },
      "The service is temporarily unavailable.",
    ],
    [
      "a message without visibility",
      400,
      { visibility: undefined, message: "NullReferenceException at Foo.Bar()" },
      "Something went wrong.",
    ],
    [
      "an unknown visibility",
      400,
      { visibility: "internal", message: "stack trace" },
      "Something went wrong.",
    ],
  ])("shows fixed copy for %s", (_, status, fields, expected) => {
    const error = gatewayErrorFromResponse(status, commonErrorBody(fields));

    expect(error.message).toBe(expected);
    expect(error.reference).toBe(CORRELATION_ID);
  });

  it.each([
    ["the original cause is system", [upstreamErrorCause(422)]],
    ["the upstream did not answer", [upstreamErrorCause(-1)]],
    [
      "a user cause comes before a system cause",
      [serviceCause(), serviceCause({ visibility: "system" })],
    ],
    [
      "the original cause is a user 503",
      [serviceCause({ statusCode: 503, message: "Try again later." })],
    ],
  ])("classifies a 424 as unavailable when %s", (_, causes) => {
    const error = gatewayErrorFromResponse(424, commonErrorBody({ causes }));

    expect(error.kind).toBe(GatewayErrorKind.Unavailable);
  });

  it.each([
    ["a 424 whose original cause is a user 400", 424, [serviceCause()]],
    ["a 424 without causes", 424, undefined],
    ["a Gateway 404", 404, undefined],
  ])("classifies %s as generic, never unanswerable", (_, status, causes) => {
    const error = gatewayErrorFromResponse(status, commonErrorBody({ causes }));

    expect(error.kind).toBe(GatewayErrorKind.Generic);
  });

  it("classifies a 502 incompatible response as unavailable", () => {
    const error = gatewayErrorFromResponse(
      502,
      commonErrorBody({
        code: 115,
        message:
          "The request could not be completed because a platform service returned an unexpected response.",
        causes: [
          {
            statusCode: 200,
            source: "DataManagement",
            code: "UPSTREAM_ERROR",
            visibility: "system",
            message:
              "The response of the DataManagement service does not match the model expected by the gateway.",
          },
        ],
      }),
    );

    expect(error.kind).toBe(GatewayErrorKind.Unavailable);
    expect(error.message).not.toContain("DataManagement");
  });

  it("adds the whole top-level correlation ID to fixed copy, not a cause's", () => {
    const error = gatewayErrorFromResponse(
      424,
      commonErrorBody({
        visibility: "system",
        correlationId: "4f0c2a9e-1111-2222-3333-444455556666",
        causes: [
          {
            ...upstreamErrorCause(503),
            correlationId: "aaaaaaaa-0000-0000-0000-000000000000",
          },
        ],
      }),
    );

    expect(error.message).toBe("The service is temporarily unavailable.");
    expect(error.reference).toBe("4f0c2a9e-1111-2222-3333-444455556666");
  });

  it("shows fixed copy without a reference when there is no top-level correlation ID", () => {
    const error = gatewayErrorFromResponse(
      400,
      commonErrorBody({ visibility: "system", correlationId: undefined }),
    );

    expect(error.message).toBe("Something went wrong.");
    expect(error.reference).toBeNull();
  });

  it("keeps only the details support needs, from the original cause", () => {
    const error = gatewayErrorFromResponse(
      424,
      commonErrorBody({
        context: { datasetId: "d-1" },
        causes: [serviceCause(), upstreamErrorCause(503, "DataManagement")],
      }),
    );

    expect(error.details).toEqual({
      kind: GatewayErrorKind.Unavailable,
      status: 424,
      code: 104,
      source: "DataManagement",
      upstreamStatus: 503,
      correlationId: CORRELATION_ID,
    });
  });

  it.each([
    ["a number", 404],
    ["a string", "DATASET_NOT_FOUND"],
  ])("reads a cause whose code is %s", (_, code) => {
    const error = gatewayErrorFromResponse(
      424,
      commonErrorBody({
        causes: [serviceCause({ code, message: "No such dataset." })],
      }),
    );

    expect(error.message).toBe("No such dataset.");
  });

  it.each([
    ["an empty 401", 401, undefined, GatewayErrorKind.Generic],
    ["an empty 404", 404, "", GatewayErrorKind.Generic],
    [
      "an HTML 502",
      502,
      "<html><body>Bad Gateway</body></html>",
      GatewayErrorKind.Unavailable,
    ],
    [
      "a list",
      400,
      [{ message: "NullReferenceException" }],
      GatewayErrorKind.Generic,
    ],
  ])("falls back to status copy for %s", (_, status, body, kind) => {
    const error = gatewayErrorFromResponse(status, body);

    expect(error.kind).toBe(kind);
    expect(error.message).toBe(
      kind === GatewayErrorKind.Unavailable
        ? "The service is temporarily unavailable."
        : "Something went wrong.",
    );
  });
});

describe("gatewayErrorFromAnswer", () => {
  const COPY = "Own copy.";
  const shown = (errors: unknown) => {
    const error = gatewayErrorFromAnswer(errors);
    return error && ownCopy(error, COPY);
  };

  it("shows a message written for users with its reference", () => {
    expect(shown([serviceCause()])).toEqual({
      text: QUESTION_UNANSWERABLE,
      chain: [
        { message: QUESTION_UNANSWERABLE, correlationId: CAUSE_CORRELATION_ID },
      ],
    });
  });

  it("shows the last cause written for users, as for a failed request", () => {
    const body = commonErrorBody({ causes: [serviceCause()] });

    expect(shown([body])).toEqual(
      shownError(gatewayErrorFromResponse(424, body), COPY),
    );
  });

  it("prefers the first error with a message for users", () => {
    expect(
      shown([
        systemErrorBody(),
        serviceCause(),
        serviceCause({ message: "Another failure." }),
      ])?.text,
    ).toBe(QUESTION_UNANSWERABLE);
  });

  it.each([
    ["marked system", systemErrorBody()],
    ["without visibility", commonErrorBody({ visibility: undefined })],
    ["with an unknown visibility", commonErrorBody({ visibility: "admin" })],
    ["with a blank message", commonErrorBody({ message: " " })],
    ["without a message", { correlationId: CORRELATION_ID }],
  ])("keeps only the reference of an error %s", (_, error) => {
    expect(shown([error])).toEqual({ text: COPY, reference: CORRELATION_ID });
  });

  it("finds the reference behind errors that have none", () => {
    expect(
      shown([null, "qwzx", { message: "qwzx" }, systemErrorBody()]),
    ).toEqual({ text: COPY, reference: CORRELATION_ID });
  });

  it.each([
    ["no errors", undefined],
    ["null", null],
    ["an empty list", []],
    ["text", "qwzx"],
    ["a list without errors", [null, "qwzx", 7]],
  ])("is null for %s", (_, errors) => {
    expect(gatewayErrorFromAnswer(errors)).toBeNull();
  });
});

describe("namesDataLocations", () => {
  it.each([
    ["no body", undefined],
    ["a string body", "DataLocations"],
    [
      "context.errors that is not a list",
      { context: { errors: "DataLocations" } },
    ],
    ["a field that is not a string", { context: { errors: [{ field: 7 }] } }],
    ["another field", { context: { errors: [{ field: "Name" }] } }],
    ["a common-format message string", { message: "DataLocations invalid" }],
  ])("is false for %s", (_, body) => {
    expect(namesDataLocations(body)).toBe(false);
  });
});
