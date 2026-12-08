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
  ACCOUNTS,
  ANSWER_TABLE,
  CONVERSATION_ID,
  DATASETS,
  FAILURE_BODY,
  FOLLOW_UP_SQL,
  GENERATED_SQL,
  LEGACY_FAILURE_BODY,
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

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createWorld({
  account = "power",
  outcome = "auto",
  datasets = DATASETS,
  questionDatasets = DATASETS,
  collections = [],
  properties = PROPERTIES,
} = {}) {
  return {
    account: ACCOUNTS[account],
    outcome,
    /** The conversation's datasets, i.e. the selection the chat opens with. */
    datasets,
    /** The datasets the question in the history was asked about. */
    questionDatasets,
    collections,
    properties,
    /** Datasets whose power-search grant was taken away during the test. */
    revoked: new Set(),
    runs: new Map(),
    ledger: [],
    unhandled: [],
    escaped: [],
    evaluations: [],
    previewLines: [],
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

const history = (world) => {
  const datasetIds = world.questionDatasets.map((dataset) => dataset.id);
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
              result: { table: ANSWER_TABLE },
            },
          ],
        },
      },
      conversation: { id: CONVERSATION_ID, name: QUESTION },
    },
  ];
};

const holdsGrant = (world, datasetId) =>
  world.account.powerDatasets.includes(datasetId) &&
  !world.revoked.has(datasetId);

const holdsPower = (world, datasetId) =>
  world.account.globalPermissions.includes("PowerSearchDataset") ||
  holdsGrant(world, datasetId);

async function evaluate(route, world, body) {
  const request = JSON.parse(body ?? "{}");
  const args = Array.isArray(request.arguments) ? request.arguments : [];
  world.evaluations.push(request);

  if (
    world.outcome === "refused" ||
    args.some((arg) => !holdsPower(world, arg.datasetId))
  ) {
    return route.fulfill(
      json({ code: 101, error: "insufficient rights" }, 401),
    );
  }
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

  if (world.outcome === "slow") await delay(8000);
  else await delay(1200);

  if (world.outcome === "fail-reason") {
    return route.fulfill(json(FAILURE_BODY, 424));
  }
  if (world.outcome === "fail-no-reason") {
    return route.fulfill(json(LEGACY_FAILURE_BODY, 424));
  }

  const id = `a0c0ffee-0000-4000-8000-${String(world.runs.size + 1).padStart(12, "0")}`;
  world.runs.set(id, {
    csv: resultCsv(request.query, args),
    previewFails: world.outcome === "preview-fails",
  });
  return route.fulfill(json({ id }));
}

async function answerGateway(route, world, local) {
  const request = route.request();
  const method = request.method();
  const [pathname, search = ""] = local.split("?");
  const entry = { method, path: local, auth: request.headers().authorization };
  world.ledger.push(entry);

  if (entry.auth !== `Bearer ${world.account.token}`) {
    return route.fulfill(json({ code: 101 }, 401));
  }

  if (method === "GET" && pathname === "/principal/me") {
    return route.fulfill(
      json({
        id: world.account.id,
        name: world.account.name,
        permissions: world.account.globalPermissions,
      }),
    );
  }

  const properties = pathname.match(/^\/dataset\/([^/]+)\/properties$/);
  if (method === "GET" && properties) {
    const body = world.properties[decodeURIComponent(properties[1])];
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
              permissions: holdsGrant(world, id)
                ? ["browsedataset", "powersearchdataset"]
                : null,
            }
          : {}),
      }),
    );
  }

  if (method === "POST" && pathname === "/dataset/query") {
    const filter = JSON.parse(request.postData() ?? "{}");
    const ids = Array.isArray(filter.ids) ? filter.ids : null;
    const items = DATASETS.filter(
      (item) => ids === null || ids.includes(item.id),
    ).map(datasetSummary);
    return route.fulfill(json({ items, count: items.length }));
  }

  if (method === "POST" && pathname === "/collection/query") {
    const items =
      request.headers()["x-request-type"] === "queryCollections"
        ? world.collections
        : [];
    return route.fulfill(json({ items, count: items.length }));
  }

  if (method === "GET" && pathname === `/conversation/${CONVERSATION_ID}`) {
    return route.fulfill(
      json({
        id: CONVERSATION_ID,
        isActive: 1,
        name: QUESTION,
        user: { id: world.account.id, name: world.account.name },
        datasets: world.datasets.map((item) => ({
          dataset: { id: item.id, code: item.code },
        })),
      }),
    );
  }

  if (method === "POST" && pathname === "/conversation/message/me/query") {
    const items = history(world);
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

  if (method === "POST" && pathname === "/search/in-data-explore") {
    await delay(1500);
    return route.fulfill(
      json({
        result: {
          entries: [
            {
              process: { sql: { query: FOLLOW_UP_SQL } },
              result: {
                table: {
                  columns: [{ columnNumber: 1, name: "note" }],
                  rows: [
                    {
                      rowNumber: 1,
                      cells: [
                        {
                          column: "note",
                          value: "Synthetic answer",
                        },
                      ],
                    },
                  ],
                },
              },
            },
          ],
        },
      }),
    );
  }

  if (method === "POST" && pathname === "/search/ad-hoc/evaluate") {
    return evaluate(route, world, request.postData());
  }

  const preview = pathname.match(/^\/search\/ad-hoc\/([^/]+)\/preview\/(\d+)$/);
  if (method === "GET" && preview) {
    const run = world.runs.get(decodeURIComponent(preview[1]));
    if (!run) return route.fulfill(json({}, 404));
    world.previewLines.push(Number(preview[2]));
    if (run.previewFails) return route.fulfill(json({}, 500));
    const lines = run.csv.split("\n").slice(0, Number(preview[2]) + 1);
    return route.fulfill(json(`${lines.join("\n")}\n`));
  }

  const download = pathname.match(
    /^\/storage\/download\/ad-hoc-query\/([^/]+)$/,
  );
  if (method === "GET" && download) {
    const id = decodeURIComponent(download[1]);
    const run = world.runs.get(id);
    if (!run) return route.fulfill(json({}, 404));
    return route.fulfill({
      status: 200,
      contentType: "text/csv",
      headers: {
        "Content-Disposition": `attachment; filename="ad-hoc-${id}.csv"`,
      },
      body: run.csv,
    });
  }

  // Calls the layout makes that the test does not depend on.
  entry.unhandled = true;
  world.unhandled.push(`${method} ${pathname}`);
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
          const { id, name, email, token } = world.account;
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

/**
 * Google Chrome, else the Chromium the installed Playwright expects, else the
 * newest Chromium already in Playwright's cache. Never installs a browser.
 * `DG_BROWSER_EXECUTABLE` overrides all three.
 */
export async function launchBrowser(chromium, { headless }) {
  const { existsSync, readdirSync } = await import("node:fs");
  const { homedir } = await import("node:os");
  const path = await import("node:path");
  if (process.env.DG_BROWSER_EXECUTABLE) {
    return chromium.launch({
      headless,
      executablePath: process.env.DG_BROWSER_EXECUTABLE,
    });
  }
  const attempts = [
    () => chromium.launch({ headless, channel: "chrome" }),
    () => chromium.launch({ headless }),
  ];
  const cache = path.join(homedir(), "Library", "Caches", "ms-playwright");
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]))) {
      for (const arch of ["chrome-mac-arm64", "chrome-mac"]) {
        const app = path.join(
          cache,
          dir,
          arch,
          "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        );
        if (existsSync(app)) {
          attempts.push(() =>
            chromium.launch({ headless, executablePath: app }),
          );
        }
      }
    }
  }
  let lastError;
  for (const attempt of attempts) {
    try {
      return await attempt();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
