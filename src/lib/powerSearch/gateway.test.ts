import { describe, expect, it, vi } from "vitest";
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

  it("reports an unreadable answer as unknown, never as granted", async () => {
    const { gateway } = gatewayWith(json({}, 500), new Error("offline"));
    await expect(gateway.readGlobalAccess()).resolves.toBe("unknown");
    await expect(gateway.readDatasetAccess("d1")).resolves.toBe("unknown");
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

  it("treats 403, and 401 with the forbidden code, as a refusal", async () => {
    const { gateway } = gatewayWith(
      json({ code: 101, error: "insufficient rights" }, 401),
      json(
        {
          source: "Gateway",
          code: 101,
          visibility: "user",
          message: "Forbidden",
        },
        403,
      ),
      json({}, 403),
    );
    for (let i = 0; i < 3; i += 1) {
      await expect(gateway.evaluate(request)).resolves.toEqual({
        kind: "refused",
      });
    }
  });

  it("treats any other 401 as a lost session, not as a refusal", async () => {
    const { gateway } = gatewayWith(
      new Response(null, { status: 401 }),
      json(
        {
          source: "Gateway",
          code: 114,
          visibility: "user",
          message: "Unauthorized",
        },
        401,
      ),
    );
    await expect(gateway.evaluate(request)).resolves.toEqual({
      kind: "signed-out",
    });
    await expect(gateway.evaluate(request)).resolves.toEqual({
      kind: "signed-out",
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

    it("keeps only the reference when the service gave no reason", async () => {
      const { gateway } = gatewayWith(legacy(null, 500));
      await expect(gateway.evaluate(request)).resolves.toEqual({
        kind: "failed",
        reason: null,
        reference: "corr-legacy",
      });
    });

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

    it("never shows other service text, which may be internal", async () => {
      const { gateway } = gatewayWith(
        legacy("psycopg2.errors.UndefinedColumn at /srv/app/run.py:88"),
        legacy({ detail: "connection to 10.0.0.5 refused" }),
      );
      for (let i = 0; i < 2; i += 1) {
        await expect(gateway.evaluate(request)).resolves.toMatchObject({
          kind: "failed",
          reason: null,
          reference: "corr-legacy",
        });
      }
    });
  });

  describe("a failed run, in the common error format (Gateway main)", () => {
    const envelope = (causes: unknown[], extra: object = {}) =>
      json(
        {
          source: "Gateway",
          code: 104,
          visibility: "user",
          message:
            "The request could not be completed because a platform service failed.",
          correlationId: "corr-new",
          causes,
          ...extra,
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
      });
    });

    it("falls back to the outer user message when every cause is internal", async () => {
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
        envelope([{ visibility: "users", message: "typo in visibility" }], {
          visibility: "system",
        }),
      );
      await expect(gateway.evaluate(request)).resolves.toEqual({
        kind: "failed",
        reason: null,
        reference: "corr-sys",
      });
      await expect(gateway.evaluate(request)).resolves.toEqual({
        kind: "failed",
        reason: null,
        reference: "corr-new",
      });
    });
  });

  it("fails without a reason or reference when nothing can be read", async () => {
    const { gateway } = gatewayWith(
      new Response("<html>Bad gateway</html>", { status: 502 }),
      json({ id: "" }),
      new Error("offline"),
    );
    for (let i = 0; i < 3; i += 1) {
      await expect(gateway.evaluate(request)).resolves.toEqual({
        kind: "failed",
        reason: null,
        reference: null,
      });
    }
  });

  it("parses the preview, a JSON string holding CSV text", async () => {
    const { gateway, transport } = gatewayWith(json("a,b\n1,2\n"));
    await expect(gateway.preview("run-1", 50)).resolves.toEqual({
      kind: "read",
      table: { columns: ["a", "b"], rows: [["1", "2"]] },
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
    const blob = await gateway.download("run-1");
    expect(blob.size).toBe(4);
    expect(transport.mock.calls[0][0]).toBe(
      "/storage/download/ad-hoc-query/run-1",
    );
  });
});

describe("tables", () => {
  it("reads only the properties the binding needs, never a contentUrl", async () => {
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
      "/dataset/d1/properties?f=dataset.name&f=distributions.id&f=distributions.kind&f=distributions.labels&f=distributions.name&f=distributions.encodingFormat&f=distributions.containedIn",
    );
  });
});
