import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import {
  ACCOUNT_A,
  DATASET,
  GATEWAY,
} from "./dataset-permissions/fixtures.mjs";
import {
  createWorld,
  loopbackOrigin,
  openContext,
  startServer,
  withinViewportWidth,
} from "./dataset-permissions/harness.mjs";

test("collection actions and Chat picker stay visible", async (t) => {
  let baseUrl = process.env.DG_BROWSER_BASE_URL;
  if (!baseUrl) {
    const dir = await mkdtemp(join(tmpdir(), "collection-actions-"));
    const server = await startServer({
      appRoot: join(import.meta.dirname, "../.."),
      port: Number(process.env.DG_BROWSER_PORT ?? 3318),
      logFile: join(dir, "server.log"),
    });
    t.after(async () => {
      await server.stop();
      await rm(dir, { recursive: true, force: true });
    });
    baseUrl = server.baseUrl;
  }
  baseUrl = loopbackOrigin(baseUrl);
  const browser = await chromium.launch({
    executablePath: process.env.DG_BROWSER_EXECUTABLE,
  });
  t.after(() => browser.close());
  const world = createWorld({
    account: ACCOUNT_A,
    datasetId: DATASET.id,
    datasetName: DATASET.name,
    globalPermissions: ["SearchDataset"],
  });
  const { page } = await openContext(browser, world, {
    baseUrl,
    viewport: { width: 390, height: 844 },
  });
  const collection = {
    id: "7b3e1d2c-5a4f-4c6b-9e8d-1f2a3b4c5d6f",
    name: "Ocean research",
    permissions: ["EditCollection", "DeleteCollection"],
    datasets: [DATASET],
    datasetCount: 1,
  };
  await page.route(`${GATEWAY}/gw/api/collection/query*`, (route) =>
    route.fulfill({ json: { items: [collection], count: 1 } }),
  );
  await page.route(
    `${GATEWAY}/gw/api/vocabulary/{fields-of-science,license}*`,
    (route) => route.fulfill({ json: [] }),
  );
  const button = (name) => page.getByRole("button", { name, exact: true });
  await t.test(
    "legacy bookmarks open the managed page without sharing controls",
    async () => {
      await page.goto(
        `${baseUrl}/browse?collection=${collection.id}&isCustom=true`,
      );
      await page.waitForURL(`${baseUrl}/collections/custom/${collection.id}`);
      await button("Delete collection").click();
      await button("Cancel").click();
      await button("Delete collection").waitFor();
      assert.equal(await button("Collection actions").count(), 0);
      assert.equal(await button("Manage permissions").count(), 0);
    },
  );
  await page.goto(`${baseUrl}/collections/custom/${collection.id}`);
  await button("Select").click({ timeout: 15000 });
  await button("Close panel").click();
  const chat = button("Chat with this collection");
  await chat.waitFor();
  await button("Selected dataset actions").click();
  const remove = button("Remove from collection");
  await remove.waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const width of [320, 390, 1280]) {
    await t.test(`${width}px`, async () => {
      await page.setViewportSize({ width, height: 844 });
      const bounds = await withinViewportWidth(page, remove);
      assert.ok(bounds.ok, bounds.detail);
      const lines = await chat.evaluate((element) => {
        const range = document.createRange();
        const text = document
          .createTreeWalker(element, NodeFilter.SHOW_TEXT)
          .nextNode();
        range.selectNodeContents(text);
        return range.getClientRects().length;
      });
      assert.equal(lines, 1);
    });
  }
  await t.test(
    "reopening the picker shows the selected row above the footer",
    async () => {
      const items = Array.from({ length: 24 }, (_, i) => ({
        ...collection,
        id: crypto.randomUUID(),
        name: `Sample ${i + 1}`,
      }));
      await page.route(`${GATEWAY}/gw/api/collection/query*`, (route) =>
        route.fulfill({ json: { items, count: items.length } }),
      );
      await page.goto(`${baseUrl}/chat`);
      await button("Collections").click({ timeout: 8000 });
      await page
        .getByText("Sample 24", { exact: true })
        .click({ timeout: 5000 });
      await button("Sample 24").click({ timeout: 5000 });
      const row = page.getByRole("button", {
        pressed: true,
        name: /Sample 24/,
      });
      await row.waitFor({ timeout: 4000 });
      const footer = page.getByRole("link", { name: "Manage my collections" });
      assert.ok(await row.evaluate((el) => document.activeElement === el));
      const box = await row.boundingBox();
      assert.ok(
        box.y + box.height <= (await footer.boundingBox()).y,
        "selected collection is hidden below the footer",
      );
    },
  );
  assert.deepEqual(world.unexpected, []);
  assert.deepEqual(world.escaped, []);
});
