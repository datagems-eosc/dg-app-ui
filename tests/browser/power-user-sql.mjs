/**
 * Expert mode browser tests for Chat
 * with a synthetic session and Gateway. See `power-user-sql/README.md`.
 * Exit code 0 only when every check passed and nothing escaped.
 */

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import {
  createReport,
  loopbackOrigin,
  startServer,
} from "./dataset-permissions/harness.mjs";
import {
  ADIGE,
  ARPAV,
  ERA5,
  FILES,
  GENERATED_SQL,
  TIME_SERIES_TABLE,
} from "./power-user-sql/fixtures.mjs";
import {
  CHAT_PATH,
  createWorld,
  openContext,
} from "./power-user-sql/harness.mjs";

const appRoot = fileURLToPath(new URL("../..", import.meta.url));

const DESKTOP = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };
const SMALLEST = { width: 320, height: 800 };
const out =
  process.env.DG_BROWSER_OUT ??
  mkdtempSync(path.join(tmpdir(), "dg-power-user-sql-browser-"));
mkdirSync(out, { recursive: true });
console.log(`Output: ${out}`);

const report = createReport();
const { check, scenario } = report;
let baseUrl = process.env.DG_BROWSER_BASE_URL;
let server = null;
let browser = null;
const worlds = [];

const shot = (page, name) =>
  page.screenshot({ path: path.join(out, `${name}.png`) });
async function openChat(options, viewport = DESKTOP, hasTouch = false) {
  const world = createWorld(options);
  worlds.push(world);
  const { context, page } = await openContext(browser, world, {
    baseUrl,
    viewport,
    hasTouch,
  });
  await page.goto(`${baseUrl}${CHAT_PATH}`, { timeout: 180_000 });
  await page.getByText("1 Jan 1991").first().waitFor({ timeout: 60_000 });
  return { world, context, page };
}

const sqlTab = (page) => page.getByRole("tab", { name: "SQL" });
const editQuery = (page) => page.getByRole("button", { name: "Edit query" });
const runButton = (page) => page.getByRole("button", { name: "Run query" });
const result = (page) => page.getByRole("region", { name: "Run result" });
const tableRow = (page, name) =>
  page.getByRole("group", { name: `Table ${name}` });
const editor = (page) => page.getByRole("textbox", { name: "SQL" });

async function openSqlPanel(page) {
  await sqlTab(page).click();
  await editQuery(page).click();
  await editor(page).waitFor();
  // Every table bound shows one "Reads from" line; Change opens the rows.
  const change = page.getByRole("button", { name: "Change" });
  if (await change.count()) await change.click();
  await tableRow(page, "tmean").waitFor();
}

async function run(page) {
  await runButton(page).click();
  await result(page).getByRole("table").waitFor();
}

try {
  browser = await chromium.launch({
    headless: process.env.DG_BROWSER_HEADED !== "1",
    executablePath: process.env.DG_BROWSER_EXECUTABLE,
  });
  if (baseUrl) baseUrl = loopbackOrigin(baseUrl);
  else {
    server = await startServer({
      appRoot,
      port: Number(process.env.DG_BROWSER_PORT ?? 3318),
      logFile: path.join(out, "next-dev.log"),
    });
    baseUrl = server.baseUrl;
  }

  await scenario("Editing, keyboard navigation and CSV download", async () => {
    const { page, context } = await openChat();
    await openSqlPanel(page);

    const sqlEditor = editor(page);
    const generated = await sqlEditor.innerText();
    await sqlEditor.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("\n-- checked");
    check(
      "typing edits the SQL and offers the reset",
      (await sqlEditor.innerText()).endsWith("-- checked") &&
        (await page
          .getByRole("button", { name: "Reset to original" })
          .count()) === 1,
    );
    await page.keyboard.press("ControlOrMeta+z");
    check(
      "undo takes the typing back",
      (await sqlEditor.innerText()) === generated,
    );
    await page.keyboard.type(" ");
    await page.getByRole("button", { name: "Reset to original" }).click();
    check(
      "Reset to original puts the generated SQL back in the editor",
      (await sqlEditor.innerText()) === generated &&
        (await page
          .getByRole("button", { name: "Reset to original" })
          .count()) === 0,
    );
    await sqlEditor.focus();
    await page.keyboard.press("Tab");
    const leftEditor = await page.evaluate(
      () => document.activeElement?.closest(".cm-editor") === null,
    );
    await page.keyboard.press("Shift+Tab");
    check(
      "Tab leaves the editor and Shift+Tab returns to it",
      leftEditor &&
        (await sqlEditor.evaluate(
          (element) => document.activeElement === element,
        )),
    );
    // More rows than the preview shows, so the download must hold the rest.
    await sqlEditor.fill(GENERATED_SQL.replace("LIMIT 100", "LIMIT 600"));
    await sqlEditor.press("ControlOrMeta+Enter");
    await result(page).getByRole("table").waitFor();
    check(
      "the run result shows the first 500 rows",
      /first 500 rows/.test(
        await result(page).getByTestId("answer-panel-title").innerText(),
      ),
    );

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      result(page).getByRole("button", { name: "Download CSV" }).click(),
    ]);
    const filename = download.suggestedFilename();
    const file = path.join(out, filename);
    await download.saveAs(file);
    const [header, ...rows] = readFileSync(file, "utf8").trim().split("\n");
    check(
      "the CSV download includes data beyond the preview",
      /^query-result-.+\.csv$/.test(filename) &&
        header === "date,lat,lon,t2m_mean,t2m_min" &&
        rows.length === 600,
      `${filename}: ${rows.length} data rows`,
    );

    await context.close();
  });

  await scenario("Table autocomplete in Chat", async () => {
    const { world, page, context } = await openChat();
    await openSqlPanel(page);
    const sql = editor(page);
    const list = page.getByRole("listbox", { name: "Suggestions" });
    const options = list.getByRole("option");
    await sql.fill("SELECT * FROM ");
    await sql.press("End");
    await page.keyboard.type("@");
    await options.filter({ hasText: ERA5.name }).first().waitFor();
    await page.keyboard.type("station");
    await options
      .filter({ hasText: ERA5.name })
      .first()
      .waitFor({ state: "hidden" });
    check(
      "typing filters suggestions to the two matching datasets",
      (await options.count()) === 2 &&
        (await options.first().innerText()).includes(ARPAV.name) &&
        (await options.nth(1).innerText()).includes(ADIGE.name),
    );
    await page.keyboard.press("ArrowDown");
    const optionId = await options.nth(1).getAttribute("id");
    check(
      "the focused editor exposes the active option to assistive technology",
      Boolean(optionId) &&
        (await sql.getAttribute("aria-activedescendant")) === optionId,
    );
    await shot(page, "table-autocomplete");
    await page.keyboard.press("Enter");
    await list.waitFor({ state: "hidden" });
    check(
      "accepting the second option inserts a readable name with no IDs",
      (await sql.innerText()) === 'SELECT * FROM "stations"',
    );
    await sql.fill("SELECT * FROM ");
    await sql.press("End");
    await page.keyboard.type("@station");
    await options.filter({ hasText: ARPAV.name }).click();
    await page.keyboard.type(" a JOIN @station");
    await options.filter({ hasText: ADIGE.name }).click();
    await page.keyboard.type(" b ON a.station_id = b.station_id LIMIT 3");
    await run(page);
    const join = world.evaluations.at(-1);
    check(
      "two same-name completions in one query bind separately",
      join.query.includes("FROM {{arg1}} a JOIN {{arg2}} b") &&
        join.arguments.map((arg) => arg.fileObjectId).join(",") ===
          [FILES.arpavStations, FILES.adigeStations].join(","),
      JSON.stringify(join),
    );
    await sql.fill("SELECT * FROM ");
    await sql.press("End");
    await page.keyboard.type("@");
    await list.waitFor();
    await page.keyboard.press("Escape");
    await list.waitFor({ state: "hidden" });
    check(
      "Escape closes the list and keeps the editor focused",
      await sql.evaluate((element) => element === document.activeElement),
    );
    await page.keyboard.type("stat");
    await list.waitFor();
    await page.keyboard.press("Tab");
    await list.waitFor({ state: "hidden" });
    check(
      "Tab leaves an open autocomplete without accepting it",
      (await sql.innerText()) === "SELECT * FROM @stat" &&
        !(await sql.evaluate((element) => element === document.activeElement)),
    );
    await context.close();
  });

  await scenario("Table list in the last table row", async () => {
    const { page, context } = await openChat();
    await openSqlPanel(page);
    const row = tableRow(page, "tmin");
    await row.getByRole("button", { name: "tmin" }).first().click();
    // The open list follows its trigger and reaches past the bottom of the
    // answer panel; no box around it may cut it off there.
    const layout = await row.evaluate((element) => {
      const list = element.querySelector("button + div");
      const bottom = list.getBoundingClientRect().bottom;
      const panel = element.closest('[role="tabpanel"]').parentElement;
      const clipping = [];
      for (let box = list.parentElement; box; box = box.parentElement) {
        const overflow = getComputedStyle(box).overflowY;
        if (
          (overflow === "hidden" || overflow === "clip") &&
          box.getBoundingClientRect().bottom < bottom
        ) {
          clipping.push(String(box.className).slice(0, 60));
        }
      }
      return {
        pastPanel: bottom > panel.getBoundingClientRect().bottom,
        clipping,
      };
    });
    await shot(page, "table-list-last-row");
    check(
      "the table list reaches past the panel edge without being cut off",
      layout.pastPanel && layout.clipping.length === 0,
      JSON.stringify(layout),
    );
    await context.close();
  });

  await scenario("Table autocomplete on a narrow touch screen", async () => {
    const { world, page, context } = await openChat(
      { datasets: [ARPAV] },
      NARROW,
      true,
    );
    await openSqlPanel(page);
    const sql = editor(page);
    await sql.fill("SELECT * FROM ");
    await sql.evaluate((element) =>
      element.scrollIntoView({ block: "center" }),
    );
    await sql.press("End");
    await page.keyboard.type("@");
    const options = page
      .getByRole("listbox", { name: "Suggestions" })
      .getByRole("option");
    const observations = options.filter({ hasText: "observations_2023.csv" });
    await observations.tap();
    await run(page);
    check(
      "tapping a table on a 390px screen runs the selected table",
      world.evaluations.at(-1).arguments[0].fileObjectId ===
        FILES.arpavObservations,
    );
    const table = result(page).getByRole("table");
    const widths = await table.evaluate((element) => {
      const frame = element.parentElement;
      return {
        page: document.documentElement.scrollWidth - window.innerWidth,
        frame: frame.scrollWidth - frame.clientWidth,
        tallest: Math.max(
          ...[...element.querySelectorAll("tbody tr")].map(
            (row) => row.getBoundingClientRect().height,
          ),
        ),
      };
    });
    check(
      "a wide result scrolls inside its frame, not the page",
      widths.page <= 0 && widths.frame > 0,
      JSON.stringify(widths),
    );
    check(
      "long cells keep rows short",
      widths.tallest <= 120,
      `${widths.tallest}px`,
    );
    await shot(page, "narrow-result");
    await context.close();
  });

  await scenario("Answer views and download on a 320px phone", async () => {
    const { page, context } = await openChat(
      { answerTable: TIME_SERIES_TABLE },
      SMALLEST,
      true,
    );
    const tab = (name) => page.getByRole("tab", { name, exact: true });
    const isFocused = (locator) =>
      locator.evaluate((element) => element === document.activeElement);
    const layout = await page
      .getByRole("tablist", { name: "Show as" })
      .evaluate((list) => {
        const header = list.parentElement;
        const style = getComputedStyle(header);
        const box = header.getBoundingClientRect();
        const left = box.left + Number.parseFloat(style.paddingLeft);
        const right = box.right - Number.parseFloat(style.paddingRight);
        return [...header.querySelectorAll("button")].map((button) => {
          const bounds = button.getBoundingClientRect();
          return {
            name: button.getAttribute("aria-label") ?? button.innerText,
            before: Math.max(0, left - bounds.left),
            past: Math.max(0, bounds.right - right),
          };
        });
      });
    check(
      "every view and the download stay inside the header",
      layout.length === 4 &&
        layout.every(({ before, past }) => before <= 0.5 && past <= 0.5),
      JSON.stringify(layout),
    );
    const rows = await page
      .getByRole("tablist", { name: "Show as" })
      .evaluate((list) => {
        const header = list.parentElement;
        const bounds = (element) => {
          const { left, right, top, bottom, width } =
            element.getBoundingClientRect();
          return { left, right, top, bottom, width };
        };
        return {
          card: bounds(header),
          list: bounds(list),
          tabs: [...list.querySelectorAll('[role="tab"]')].map(bounds),
          summary: bounds(
            header.querySelector('[data-testid="answer-panel-title"]'),
          ),
          download: bounds(header.querySelector('[aria-label="Download CSV"]')),
        };
      });
    const { card, list, tabs, summary, download: icon } = rows;
    const tabWidths = tabs.map((bounds) => bounds.width);
    check(
      "the views fill the first row evenly, equally far from both card edges",
      Math.abs(list.left - card.left - (card.right - list.right)) <= 0.5 &&
        list.left - card.left <= 16 &&
        Math.max(...tabWidths) - Math.min(...tabWidths) <= 1.5,
      JSON.stringify({ card, list, tabWidths }),
    );
    check(
      "the summary and the download share the second row",
      Math.min(summary.top, icon.top) >= list.bottom &&
        summary.right <= icon.left &&
        Math.abs(
          (summary.top + summary.bottom) / 2 - (icon.top + icon.bottom) / 2,
        ) <= 1 &&
        Math.abs(icon.right - list.right) <= 0.5,
      JSON.stringify({ list, summary, icon }),
    );
    await shot(page, "smallest-table");
    const download = async (name) => {
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name }).tap(),
      ]);
      return file.suggestedFilename();
    };
    const csv = await download("Download CSV");
    const tabTop = () =>
      tab("Chart").evaluate((element) => element.getBoundingClientRect().top);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const topOnTable = await tabTop();
    await tab("Table").press("ArrowRight");
    const chartFocused = await isFocused(tab("Chart"));
    const topOnChart = await tabTop();
    check(
      "opening the chart at the end of the page keeps the views in place",
      Math.abs(topOnChart - topOnTable) <= 1,
      `${topOnTable}px, ${topOnChart}px`,
    );
    const png = await download("Download chart (PNG)");
    check(
      "the download follows the view",
      csv.endsWith(".csv") && png.endsWith(".png"),
      `${csv}, ${png}`,
    );
    await tab("SQL").tap();
    await editQuery(page).waitFor();
    const sql = await page
      .getByRole("tablist", { name: "Show as" })
      .evaluate((list) => {
        const header = list.parentElement;
        const bounds = (element) => element.getBoundingClientRect().toJSON();
        const title = header.querySelector(
          '[data-testid="answer-panel-title"]',
        );
        return {
          list: bounds(list),
          buttons: [...header.querySelectorAll("button:not([role=tab])")].map(
            bounds,
          ),
          title: bounds(title),
          titleFits: title.scrollWidth <= title.clientWidth,
        };
      });
    const [edit, copy] = sql.buttons;
    check(
      "Edit query and Copy evenly fill the row under the views, above a one-line title",
      sql.buttons.length === 2 &&
        edit.top >= sql.list.bottom &&
        edit.top === copy.top &&
        Math.abs(edit.width - copy.width) <= 0.5 &&
        Math.abs(edit.left - sql.list.left) <= 0.5 &&
        Math.abs(copy.right - sql.list.right) <= 0.5 &&
        sql.title.top >= copy.bottom &&
        Math.abs(sql.title.left - sql.list.left) <= 0.5 &&
        sql.title.height >= 16 &&
        sql.title.height <= 24 &&
        sql.titleFits,
      JSON.stringify(sql),
    );
    await shot(page, "smallest-sql");
    await tab("SQL").press("ArrowRight");
    check(
      "arrow keys move between the views and wrap around",
      chartFocused && (await isFocused(tab("Table"))),
    );
    await context.close();
  });

  const escaped = worlds.flatMap((world) => world.escaped);
  check(
    "no request left the machine",
    escaped.length === 0,
    escaped.join(", "),
  );
} catch (error) {
  check("journey completed", false, error?.stack ?? String(error));
} finally {
  await browser?.close();
  await server?.stop();
}

writeFileSync(
  path.join(out, "results.json"),
  JSON.stringify(report.results, null, 2),
);
const failed = report.results.filter((result) => !result.ok).length;
console.log(
  `${report.results.length - failed}/${report.results.length} checks passed.`,
);
process.exit(failed === 0 ? 0 : 1);
