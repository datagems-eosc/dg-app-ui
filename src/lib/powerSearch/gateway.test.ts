import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as logger from "@/lib/logger";
import { createPowerSearchGateway } from "./gateway";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const gatewayWith = (...responses: Array<Response | Error>) => {
  const transport = vi.fn(async (_path: string, _init: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error("no response queued");
    if (next instanceof Error) throw next;
    return next;
  });
  return { gateway: createPowerSearchGateway(transport), transport };
};

beforeEach(() => {
  vi.spyOn(logger, "logApiError").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("power search access", () => {
  it("reads the global permission from principal/me, in any letter case", async () => {
    const { gateway, transport } = gatewayWith(
      json({ permissions: ["BrowseDataset", "PowerSearchDataset"] }),
    );
    await expect(gateway.readGlobalAccess()).resolves.toBe("granted");
    expect(transport.mock.calls[0][0]).toBe("/principal/me?f=permissions");
  });

  it("reads a dataset grant from the dataset projection", async () => {
    const { gateway, transport } = gatewayWith(
      json({ id: "d1", permissions: ["powersearchdataset"] }),
      json({ id: "d2" }),
    );
    await expect(gateway.readDatasetAccess("d1")).resolves.toBe("granted");
    await expect(gateway.readDatasetAccess("d2")).resolves.toBe("not-granted");
    expect(transport.mock.calls[0][0]).toBe(
      "/dataset/d1?f=id&f=permissions.powerSearchDataset",
    );
  });

  it.each([
    ["server failure", json({}, 500), "unknown"],
    ["network failure", new Error("offline"), "unknown"],
    ["malformed response", json(null), "unknown"],
    ["missing permissions", json({}), "not-granted"],
    [
      "permission object",
      json({ permissions: { PowerSearchDataset: true } }),
      "not-granted",
    ],
  ])("fails closed on %s", async (_, response, answer) => {
    const { gateway } = gatewayWith(response);
    await expect(gateway.readGlobalAccess()).resolves.toBe(answer);
  });
});

describe("ad-hoc runs", () => {
  const request = {
    query: "SELECT * FROM {{arg1}} AS t",
    arguments: [{ argName: "arg1", datasetId: "d1", fileObjectId: "f1" }],
  };

  it("posts the query with its arguments and returns the run id", async () => {
    const { gateway, transport } = gatewayWith(json({ id: "run-1" }));
    await expect(gateway.evaluate(request)).resolves.toEqual({
      kind: "ran",
      id: "run-1",
    });
    const [path, init] = transport.mock.calls[0];
    expect(path).toBe("/search/ad-hoc/evaluate?f=id");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual(request);
  });

  it("reports the reference and status of a failed run without logging its content", async () => {
    const { gateway } = gatewayWith(
      json(
        {
          code: 104,
          correlationId: "corr-safe-1234",
          visibility: "user",
          message: "Invalid SELECT from customer_data.",
          causes: [{ visibility: "system", message: "private details" }],
        },
        424,
      ),
    );
    await expect(gateway.evaluate(request)).resolves.toEqual({
      kind: "failed",
      reason: "Invalid SELECT from customer_data.",
      reference: "corr-safe-1234",
      chain: [
        {
          message: "Invalid SELECT from customer_data.",
          correlationId: "corr-safe-1234",
        },
      ],
    });
    expect(logger.logApiError).toHaveBeenCalledExactlyOnceWith(
      "evaluatePowerSearch",
      expect.any(String),
      expect.objectContaining({
        status: 424,
        correlationId: "corr-safe-1234",
      }),
    );
    const calls = JSON.stringify(vi.mocked(logger.logApiError).mock.calls);
    expect(calls).not.toContain("customer_data");
    expect(calls).not.toContain("private details");
  });

  it.each([
    ["403", json({}, 403), "refused"],
    ["401 with code 101", json({ code: 101 }, 401), "refused"],
    ["401 without a body", new Response(null, { status: 401 }), "signed-out"],
    [
      "401 with code 114",
      json(
        {
          source: "Gateway",
          code: 114,
          visibility: "user",
          message: "Unauthorized",
        },
        401,
      ),
      "signed-out",
    ],
  ])("classifies %s", async (_, response, kind) => {
    const { gateway } = gatewayWith(response);
    await expect(gateway.evaluate(request)).resolves.toEqual({
      kind,
    });
  });

  describe("a failed run in the legacy Gateway format", () => {
    const legacy = (payload: unknown, statusCode = 400) =>
      json(
        {
          code: 104,
          error: "error communicating with underpinning service",
          correlationId: "corr-legacy",
          message: { source: "TaskOrchestrator", statusCode, payload },
        },
        424,
      );

    it("shows a validation message the service wrote for users", async () => {
      const { gateway } = gatewayWith(
        legacy(
          JSON.stringify({
            code: 102,
            error: "validation error",
            message: [
              { Key: "query", Value: ["Subqueries are not supported."] },
            ],
          }),
        ),
      );
      await expect(gateway.evaluate(request)).resolves.toMatchObject({
        kind: "failed",
        reason: "Subqueries are not supported.",
      });
    });

    it.each([
      ["no payload", legacy(null, 500)],
      [
        "non-JSON body",
        legacy("psycopg2.errors.UndefinedColumn at /srv/app/run.py:88"),
      ],
      [
        "internal details",
        legacy({ detail: "connection to 10.0.0.5 refused" }),
      ],
      [
        "message array without validation code",
        legacy({ code: 100, message: [{ Value: ["private details"] }] }),
      ],
    ])("keeps only the reference for %s", async (_, response) => {
      const { gateway } = gatewayWith(response);
      await expect(gateway.evaluate(request)).resolves.toEqual({
        kind: "failed",
        reason: null,
        reference: "corr-legacy",
        chain: [],
      });
    });
  });

  describe("a failed run, in the common error format (Gateway main)", () => {
    const envelope = (causes: unknown[]) =>
      json(
        {
          source: "Gateway",
          code: 104,
          visibility: "user",
          message:
            "The request could not be completed because a platform service failed.",
          correlationId: "corr-new",
          causes,
        },
        424,
      );

    it("shows the last cause written for users", async () => {
      const { gateway } = gatewayWith(
        envelope([
          {
            statusCode: 400,
            source: "dg-task-orchestrator",
            code: "E1",
            visibility: "user",
            message: "The query could not be run.",
          },
          {
            source: "dg-sql-runner",
            code: "E2",
            visibility: "system",
            message: "stack trace",
          },
          {
            source: "dg-sql-runner",
            code: "E3",
            visibility: "user",
            message: "UNION is not supported.",
          },
        ]),
      );
      await expect(gateway.evaluate(request)).resolves.toEqual({
        kind: "failed",
        reason: "UNION is not supported.",
        reference: "corr-new",
        chain: [
          {
            message:
              "The request could not be completed because a platform service failed.",
            correlationId: "corr-new",
          },
          { message: "The query could not be run." },
          { message: "UNION is not supported." },
        ],
      });
    });

    it("shows the Gateway's own message, with its reference, when every cause is internal", async () => {
      const { gateway } = gatewayWith(
        envelope([
          {
            statusCode: 500,
            source: "TaskOrchestrator",
            code: "UPSTREAM_ERROR",
            visibility: "system",
            message:
              "The TaskOrchestrator service returned an error response with status code 500.",
          },
        ]),
      );
      await expect(gateway.evaluate(request)).resolves.toEqual({
        kind: "failed",
        reason:
          "The request could not be completed because a platform service failed.",
        reference: "corr-new",
        chain: [
          {
            message:
              "The request could not be completed because a platform service failed.",
            correlationId: "corr-new",
          },
        ],
      });
    });

    it("shows the Gateway's own user message when nothing was forwarded", async () => {
      const { gateway } = gatewayWith(
        json(
          {
            source: "dg-app-api",
            code: 102,
            visibility: "user",
            message: "The request is not valid.",
            correlationId: "corr-valid",
          },
          400,
        ),
      );
      await expect(gateway.evaluate(request)).resolves.toEqual({
        kind: "failed",
        reason: "The request is not valid.",
        reference: "corr-valid",
        chain: [
          { message: "The request is not valid.", correlationId: "corr-valid" },
        ],
      });
    });

    it("shows nothing but the reference for an internal error", async () => {
      const { gateway } = gatewayWith(
        json(
          {
            source: "Gateway",
            code: 100,
            visibility: "system",
            message: "NullReferenceException",
            correlationId: "corr-sys",
          },
          500,
        ),
      );
      await expect(gateway.evaluate(request)).resolves.toEqual({
        kind: "failed",
        reason: null,
        reference: "corr-sys",
        chain: [],
      });
    });
  });

  it.each([
    [
      "non-JSON response",
      new Response("<html>Bad gateway</html>", { status: 502 }),
    ],
    ["empty run id", json({ id: "" })],
    ["network failure", new Error("offline")],
  ])("fails without a reason or reference on %s", async (_, response) => {
    const { gateway } = gatewayWith(response);
    await expect(gateway.evaluate(request)).resolves.toEqual({
      kind: "failed",
      reason: null,
      reference: null,
      chain: [],
    });
  });

  const csv = "a,b\n1,2\n3,4\n";

  it.each([
    ["plain", csv],
    ["double-encoded", JSON.stringify(csv)],
  ])("parses the %s CSV preview", async (_, body) => {
    const { gateway, transport } = gatewayWith(json(body));
    await expect(gateway.preview("run-1", 50)).resolves.toEqual({
      kind: "read",
      table: {
        columns: ["a", "b"],
        rows: [
          ["1", "2"],
          ["3", "4"],
        ],
      },
    });
    expect(transport.mock.calls[0][0]).toBe("/search/ad-hoc/run-1/preview/50");
  });

  it("reports a preview it cannot read as failed", async () => {
    const { gateway } = gatewayWith(json({}, 500));
    await expect(gateway.preview("run-1", 50)).resolves.toEqual({
      kind: "failed",
    });
  });

  it("downloads the result CSV", async () => {
    const { gateway, transport } = gatewayWith(
      new Response("a,b\n", { headers: { "Content-Type": "text/csv" } }),
    );
    await gateway.download("run-1");
    expect(transport.mock.calls[0][0]).toBe(
      "/storage/download/ad-hoc-query/run-1",
    );
  });
});

describe("tables", () => {
  it("reads only the properties the binding and column suggestions need, never a contentUrl", async () => {
    const { gateway, transport } = gatewayWith(
      json({ distributions: [] }),
      json({}, 403),
    );
    await expect(gateway.readTables("d1")).resolves.toEqual({
      kind: "read",
      tables: [],
    });
    await expect(gateway.readTables("d1")).resolves.toEqual({ kind: "failed" });
    expect(transport.mock.calls[0][0]).toBe(
      "/dataset/d1/properties?f=dataset.name&f=distributions.id&f=distributions.kind&f=distributions.labels&f=distributions.name&f=distributions.encodingFormat&f=distributions.containedIn&f=recordSets.fields.name&f=recordSets.fields.sources",
    );
  });
});
