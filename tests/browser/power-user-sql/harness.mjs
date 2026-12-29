/**
 * Synthetic session and Gateway for the Expert mode browser tests. The app is
 * the real Next.js dev server; `/__env.js`, `/api/auth/*` and every Gateway
 * request are answered here. Requests to any other origin are aborted.
 * Nothing reaches a real Gateway, account or dataset.
 */

import { GATEWAY } from "../dataset-permissions/fixtures.mjs";
import {
  classifyRequest,
  loopbackOrigin,
} from "../dataset-permissions/harness.mjs";
import {
  ACCOUNT,
  ANSWER_TABLE,
  CONVERSATION_ID,
  DATASETS,
  GENERATED_SQL,
  PROPERTIES,
  QUESTION,
  resultCsv,
} from "./fixtures.mjs";

export const CHAT_PATH = `/chat/${CONVERSATION_ID}`;

const json = (body, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

export function createWorld({
  datasets = DATASETS,
  answerTable = ANSWER_TABLE,
} = {}) {
  return {
    datasets,
    answerTable,
    runs: new Map(),
    escaped: [],
    evaluations: [],
  };
}

const ENV_BODY = (appOrigin) =>
  `window.__env=${JSON.stringify({
    BASE_PATH: "",
    APP_NAME: "DataGEMS",
    DATAGEMS_API_BASE_URL: GATEWAY,
    APP_BASE_URL: appOrigin,
    DEPLOYMENT_ENV: "playground",
  })};`;

const datasetSummary = (dataset) => ({
  id: dataset.id,
  code: dataset.code,
  name: dataset.name,
  description: `${dataset.name} (synthetic dataset).`,
  headline: dataset.name,
  license: "CC BY 4.0",
  keywords: ["temperature", "Veneto"],
  fieldOfScience: ["Earth and related environmental sciences"],
  language: ["en"],
  country: ["IT"],
  datePublished: "2024-03-01",
  status: "ready",
  size: 1024 * 1024 * 42,
});

const history = (answerTable) => {
  const datasetIds = DATASETS.map((dataset) => dataset.id);
  return [
    {
      id: "m-question",
      kind: 2,
      createdAt: "2026-12-04T09:00:00.000000Z",
      data: { payload: { question: QUESTION, datasetIds } },
      conversation: { id: CONVERSATION_ID, name: QUESTION },
    },
    {
      id: "m-answer",
      kind: 3,
      createdAt: "2026-12-04T09:00:12.000000Z",
      data: {
        payload: {
          entries: [
            {
              process: { sql: { query: GENERATED_SQL } },
              result: { table: answerTable },
            },
          ],
        },
      },
      conversation: { id: CONVERSATION_ID, name: QUESTION },
    },
  ];
};

async function evaluate(route, world, body) {
  const request = JSON.parse(body ?? "{}");
  const args = Array.isArray(request.arguments) ? request.arguments : [];
  world.evaluations.push(request);

  const placeholders = [...String(request.query).matchAll(/\{\{(\w+)\}\}/g)];
  const named = new Set(args.map((arg) => arg.argName));
  if (
    args.length === 0 ||
    placeholders.some((match) => !named.has(match[1])) ||
    args.some(
      (arg) =>
        !arg.datasetId ||
        !arg.fileObjectId ||
        !String(request.query).includes(`{{${arg.argName}}}`),
    )
  ) {
    return route.fulfill(json({ code: 100, error: "validation" }, 400));
  }

  const id = `a0c0ffee-0000-4000-8000-${String(world.runs.size + 1).padStart(12, "0")}`;
  world.runs.set(id, resultCsv(request.query, args));
  return route.fulfill(json({ id }));
}

async function answerGateway(route, world, local) {
  const request = route.request();
  const method = request.method();
  const [pathname, search = ""] = local.split("?");

  if (request.headers().authorization !== `Bearer ${ACCOUNT.token}`) {
    return route.fulfill(json({ code: 101 }, 401));
  }

  if (method === "GET" && pathname === "/principal/me") {
    return route.fulfill(
      json({
        id: ACCOUNT.id,
        name: ACCOUNT.name,
        permissions: ACCOUNT.globalPermissions,
      }),
    );
  }

  const properties = pathname.match(/^\/dataset\/([^/]+)\/properties$/);
  if (method === "GET" && properties) {
    const body = PROPERTIES[decodeURIComponent(properties[1])];
    return route.fulfill(body ? json(body) : json({}, 404));
  }

  const dataset = pathname.match(/^\/dataset\/([^/]+)$/);
  if (method === "GET" && dataset) {
    const id = decodeURIComponent(dataset[1]);
    const found = DATASETS.find((item) => item.id === id);
    if (!found) return route.fulfill(json({}, 404));
    return route.fulfill(
      json({
        ...datasetSummary(found),
        ...(search.includes("permissions")
          ? {
              permissions: [
                "browsedataset",
                "searchdataset",
                "powersearchdataset",
              ],
            }
          : {}),
      }),
    );
  }

  if (method === "POST" && pathname === "/dataset/query") {
    const filter = JSON.parse(request.postData() ?? "{}");
    const ids = Array.isArray(filter.ids) ? filter.ids : null;
    // The Chat selection keeps only datasets the caller can search.
    const withPermissions = JSON.stringify(filter.project ?? {}).includes(
      "permissions",
    );
    const items = DATASETS.filter(
      (item) => ids === null || ids.includes(item.id),
    ).map((item) => ({
      ...datasetSummary(item),
      ...(withPermissions
        ? { permissions: ["browsedataset", "searchdataset"] }
        : {}),
    }));
    return route.fulfill(json({ items, count: items.length }));
  }

  if (method === "GET" && pathname === `/conversation/${CONVERSATION_ID}`) {
    return route.fulfill(
      json({
        id: CONVERSATION_ID,
        isActive: 1,
        name: QUESTION,
        user: { id: ACCOUNT.id, name: ACCOUNT.name },
        datasets: world.datasets.map((item) => ({
          dataset: { id: item.id, code: item.code },
        })),
      }),
    );
  }

  if (method === "POST" && pathname === "/conversation/message/me/query") {
    const items = history(world.answerTable);
    return route.fulfill(json({ items, count: items.length }));
  }

  if (method === "POST" && pathname === "/conversation/me/query") {
    return route.fulfill(
      json({
        items: [
          {
            id: CONVERSATION_ID,
            name: QUESTION,
            createdAt: "2026-12-04T09:00:00Z",
            updatedAt: "2026-12-04T09:00:12Z",
          },
        ],
        count: 1,
      }),
    );
  }

  if (method === "POST" && pathname === "/search/ad-hoc/evaluate") {
    return evaluate(route, world, request.postData());
  }

  const preview = pathname.match(/^\/search\/ad-hoc\/([^/]+)\/preview\/(\d+)$/);
  if (method === "GET" && preview) {
    const csv = world.runs.get(decodeURIComponent(preview[1]));
    if (!csv) return route.fulfill(json({}, 404));
    const lines = csv.split("\n").slice(0, Number(preview[2]) + 1);
    return route.fulfill(json(JSON.stringify(lines.join("\n"))));
  }

  const download = pathname.match(
    /^\/storage\/download\/ad-hoc-query\/([^/]+)$/,
  );
  if (method === "GET" && download) {
    const id = decodeURIComponent(download[1]);
    const csv = world.runs.get(id);
    if (!csv) return route.fulfill(json({}, 404));
    return route.fulfill({
      status: 200,
      contentType: "text/csv",
      headers: {
        "Content-Disposition": `attachment; filename="ad-hoc-${id}.csv"`,
      },
      body: csv,
    });
  }

  // Calls the layout makes that the test does not depend on.
  if (method === "POST" && pathname.endsWith("/query")) {
    return route.fulfill(json({ items: [], count: 0 }));
  }
  return route.fulfill(json(method === "GET" ? [] : {}));
}

export function createRouteHandler(world, baseUrl) {
  const appOrigin = loopbackOrigin(baseUrl);
  return async (route) => {
    const url = route.request().url();
    const { target, local } = classifyRequest(url, appOrigin);
    switch (target) {
      case "app":
        if (local.startsWith("/__env.js")) {
          return route.fulfill({
            contentType: "application/javascript",
            body: ENV_BODY(appOrigin),
          });
        }
        if (local.startsWith("/api/auth/session")) {
          const { id, name, email, token } = ACCOUNT;
          return route.fulfill(
            json({
              user: { id, name, email },
              accessToken: token,
              expires: "2099-01-01T00:00:00.000Z",
            }),
          );
        }
        if (local.startsWith("/api/auth/")) return route.fulfill(json({}));
        return route.continue();
      case "gateway":
        return answerGateway(route, world, local);
      case "inline":
        return route.continue();
      default:
        world.escaped.push(url);
        return route.abort();
    }
  };
}

export async function openContext(
  browser,
  world,
  { baseUrl, viewport, hasTouch = false },
) {
  const context = await browser.newContext({
    viewport,
    hasTouch,
    acceptDownloads: true,
  });
  await context.route("**/*", createRouteHandler(world, baseUrl));
  const page = await context.newPage();
  return { context, page };
}
