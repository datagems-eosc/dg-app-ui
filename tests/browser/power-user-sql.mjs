/**
 * Expert mode browser tests for Chat
 * with a synthetic session and Gateway. See `power-user-sql/README.md`.
 * Exit code 0 only when every check passed and nothing escaped.
 */

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createReport,
  loopbackOrigin,
  startServer,
} from "./dataset-permissions/harness.mjs";
import {
  ACCOUNTS,
  ADIGE,
  ARPAV,
  ERA5,
  FILES,
  PROPERTIES,
} from "./power-user-sql/fixtures.mjs";
import {
  CHAT_PATH,
  createWorld,
  launchBrowser,
  openContext,
} from "./power-user-sql/harness.mjs";

const appRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const { chromium } = createRequire(path.join(appRoot, "package.json"))(
  "playwright",
);

const DESKTOP = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 844 };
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
/** The SQL panel and its result, in a tall window so the fixed chat input sits below them. */
async function cardShot(page, name) {
  const size = page.viewportSize();
  await page.setViewportSize({ width: size.width, height: 2200 });
  try {
    await page
      .getByRole("button", { name: /^SQL query/ })
      .evaluate((element) => element.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(out, `${name}.png`) });
  } finally {
    await page.setViewportSize(size);
  }
}

async function openChat(options, viewport = DESKTOP, hasTouch = false) {
  const world = createWorld(options);
  worlds.push(world);
  const { context, page } = await openContext(browser, world, {
    baseUrl,
    viewport,
    hasTouch,
  });
  await page.goto(`${baseUrl}${CHAT_PATH}`, { timeout: 180_000 });
  await page.getByText("1991-01-01").first().waitFor({ timeout: 60_000 });
  return { world, context, page };
}

const expertSwitch = (page) =>
  page.getByRole("button", { name: "Toggle expert mode" });
const sqlToggle = (page) => page.getByRole("button", { name: /^SQL query/ });
const runButton = (page) => page.getByRole("button", { name: "Run query" });
const result = (page) => page.getByRole("region", { name: "Query result" });
const tableRow = (page, name) =>
  page.getByRole("group", { name: `Table ${name}` });
const editor = (page) => page.getByRole("textbox", { name: "SQL" });

async function openSqlPanel(page) {
  await expertSwitch(page).click();
  await sqlToggle(page).click();
  await tableRow(page, "tmean").waitFor();
}

async function run(page) {
  await runButton(page).click();
  await result(page).waitFor();
}

/** The element is on screen and not under the sticky header or the fixed chat input. */
const seen = (locator) =>
  locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const x = box.left + Math.min(box.width / 2, 40);
    return [box.top + 2, box.bottom - 2].every((y) => {
      const hit = document.elementFromPoint(x, y);
      return hit !== null && (element.contains(hit) || hit.contains(element));
    });
  });
const scrollY = (page) => page.evaluate(() => window.scrollY);
const resultHeading = (page) =>
  result(page).getByRole("heading", { name: "Query result" });

/** Puts the Run button just above the fixed chat input, the usual spot after reading the SQL. */
async function bringRunToBottom(page) {
  await runButton(page).evaluate((button) => {
    const input = document
      .querySelector('textarea[placeholder^="Ask about"]')
      ?.closest(".fixed");
    const limit = input?.getBoundingClientRect().top ?? window.innerHeight;
    window.scrollBy(0, button.getBoundingClientRect().bottom - limit + 12);
  });
  await page.waitForTimeout(150);
}

async function runSql(page, sql) {
  await editor(page).fill(sql);
  await runButton(page).click();
  await result(page)
    .getByText(/Running the query/)
    .first()
    .waitFor();
  await result(page)
    .getByText(/^(\d+ rows?|First 50 rows|No rows returned\.)$/)
    .first()
    .waitFor({ timeout: 20_000 });
}

const renderedRows = (page) => result(page).locator("tbody tr").count();

try {
  if (baseUrl) baseUrl = loopbackOrigin(baseUrl);
  else {
    server = await startServer({
      appRoot,
      port: Number(process.env.DG_BROWSER_PORT ?? 3318),
      logFile: path.join(out, "next-dev.log"),
    });
    baseUrl = server.baseUrl;
  }
  browser = await launchBrowser(chromium, {
    headless: process.env.DG_BROWSER_HEADED !== "1",
  });

  await scenario(
    "Power user: generated SQL runs, previews and downloads",
    async () => {
      const { world, page, context } = await openChat({ account: "power" });
      await expertSwitch(page).waitFor({ timeout: 15_000 });
      check("Expert mode switch is shown to a dataset-level power user", true);
      check(
        "the SQL stays hidden until Expert mode is on",
        (await sqlToggle(page).count()) === 0,
      );
      await openSqlPanel(page);
      check(
        "tmean and tmin are matched by exact name, with no warning",
        (await tableRow(page, "tmean")
          .getByRole("button", { name: "tmean" })
          .count()) === 1 &&
          (await tableRow(page, "tmin")
            .getByRole("button", { name: "tmin" })
            .count()) === 1 &&
          (await page.getByText(/Found in|Not found/).count()) === 0,
      );
      await shot(page, "01-chat-expert-mode");
      await cardShot(page, "01b-sql-panel");

      const sqlEditor = editor(page);
      const generated = await sqlEditor.innerText();
      check(
        "the SQL is in a code editor with highlighted keywords",
        await sqlEditor.evaluate((element) => {
          const keyword = [...element.querySelectorAll("span")].find(
            (span) => span.textContent?.trim() === "SELECT",
          );
          return (
            element.classList.contains("cm-content") &&
            keyword !== undefined &&
            getComputedStyle(keyword).color === "rgb(29, 78, 216)"
          );
        }),
      );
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
      await page.keyboard.press("ControlOrMeta+Enter");
      await result(page).getByRole("table").waitFor();
      check(
        "Ctrl+Enter (Cmd+Enter) in the editor runs the query",
        (await sqlEditor.innerText()) === generated,
      );
      await cardShot(page, "01c-sql-editor-run");

      const before = world.ledger.length;
      await run(page);
      await result(page).getByRole("table").waitFor();
      const request = world.evaluations.at(-1);
      check(
        "evaluate gets placeholders with aliases and bound arguments",
        request.query.includes("FROM {{arg1}} AS tmean") &&
          request.query.includes("JOIN {{arg2}} AS tmin") &&
          request.arguments[0].fileObjectId === FILES.tmean &&
          typeof request.arguments[0].databaseConnectionId === "string",
        request.query,
      );
      check(
        "the preview shows the first 50 rows",
        (await result(page)
          .getByText("First 50 rows", { exact: true })
          .count()) === 1,
      );
      check(
        "the run is outside the conversation",
        (await result(page)
          .getByText("Not saved to the conversation")
          .count()) === 1 &&
          !world.ledger
            .slice(before)
            .some(
              (entry) =>
                /\/(conversation|search\/in-data-explore)/.test(entry.path) &&
                entry.method !== "GET" &&
                !entry.path.includes("/query"),
            ),
      );
      await cardShot(page, "02-result-preview");

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        result(page).getByRole("button", { name: "Download CSV" }).click(),
      ]);
      const file = path.join(out, download.suggestedFilename());
      await download.saveAs(file);
      const lines = readFileSync(file, "utf8").trim().split("\n");
      check(
        "the downloaded CSV holds the header and all 100 rows",
        lines.length === 101 && lines[0] === "date,lat,lon,t2m_mean,t2m_min",
        `${download.suggestedFilename()}: ${lines.length} lines`,
      );

      await editor(page).fill(
        "SELECT s.station_id, s.name FROM stations s ORDER BY s.name",
      );
      check(
        "a result is marked outdated after the SQL changes",
        (await page.getByText("The SQL changed since this run.").count()) === 1,
      );
      const stations = tableRow(page, "stations");
      check(
        "a name found in two datasets is ambiguous and blocks the run",
        (await stations
          .getByText("Found in 2 datasets. Choose one.")
          .count()) === 1 && (await runButton(page).isDisabled()),
      );
      await cardShot(page, "03-ambiguous");
      await stations.scrollIntoViewIfNeeded();
      await stations.getByRole("button", { name: "Choose a table" }).click();
      await shot(page, "03b-choose-open");
      await page.getByRole("button", { name: "stations.csv" }).first().click();
      check(
        "choosing ARPAV's file unblocks the run",
        (await stations
          .getByRole("button", { name: "stations.csv" })
          .count()) === 1 && (await runButton(page).isEnabled()),
      );
      await run(page);
      await result(page).getByText("Verona Villafranca").waitFor();
      check(
        "the run reads ARPAV's stations.csv",
        world.evaluations.at(-1).arguments[0].fileObjectId ===
          FILES.arpavStations,
      );

      await editor(page).fill("SELECT * FROM rainfall r");
      check(
        "a table not in the selected datasets blocks the run",
        (await tableRow(page, "rainfall")
          .getByText("Not found in the selected datasets.")
          .count()) === 1 && (await runButton(page).isDisabled()),
      );
      await editor(page).fill(
        "WITH x AS (SELECT * FROM tmean) SELECT * FROM x",
      );
      check(
        "WITH and subqueries are flagged against the limits",
        (await page
          .getByText(/This query may not run: it uses WITH, has a subquery/)
          .count()) === 1,
      );

      await page.getByRole("button", { name: "Reset to original" }).click();
      await editor(page).fill(
        (await editor(page).innerText()).replace(
          "BETWEEN '1991-01-01' AND '1991-01-31'",
          "BETWEEN '1949-01-01' AND '1949-01-31'",
        ),
      );
      await run(page);
      await result(page)
        .getByText("No rows returned.", { exact: true })
        .waitFor();
      check("a run with no rows says so", true);

      world.outcome = "fail-reason";
      await run(page);
      await result(page).getByText("The query didn't run").waitFor();
      check(
        "a failed run shows the cause written for users and a reference",
        (await result(page)
          .getByText("Column tmean.t2m_avg does not exist.")
          .count()) === 1 &&
          (await result(page).getByText("Reference: 7f3c2a91").count()) === 1,
      );
      check(
        "an internal cause is never shown",
        (await result(page)
          .getByText(/psycopg|run\.py/)
          .count()) === 0,
      );
      await cardShot(page, "04-failed");

      world.outcome = "fail-no-reason";
      await run(page);
      await result(page)
        .getByText(/The service didn't say why/)
        .waitFor();
      check(
        "a failure in the legacy format gives generic copy and a reference",
        (await result(page).getByText("Reference: b985fe9c").count()) === 1,
      );

      world.outcome = "refused";
      await run(page);
      await result(page).getByText("No access to run this query").waitFor();
      check("a refusal (401) is explained", true);
      await cardShot(page, "05-refused");

      world.outcome = "slow";
      await runButton(page).click();
      await result(page)
        .getByText(/Running the query/)
        .first()
        .waitFor();
      check(
        "a running query shows the working status and holds the button",
        (await runButton(page).getAttribute("aria-disabled")) === "true",
      );
      await cardShot(page, "06-running");
      await result(page)
        .getByText("No rows returned.", { exact: true })
        .waitFor({ timeout: 20_000 });

      world.outcome = "preview-fails";
      await page.getByRole("button", { name: "Reset to original" }).click();
      await run(page);
      await result(page)
        .getByText("The query ran, but the preview didn't load")
        .waitFor();
      check(
        "a failed preview still offers the CSV",
        (await result(page)
          .getByRole("button", { name: "Download CSV" })
          .count()) === 1,
      );
      check(
        "the answer's own table is unchanged",
        (await page.getByText("1991-01-02").count()) >= 1,
      );
      await context.close();
    },
  );

  await scenario("User without power search", async () => {
    const { world, page, context } = await openChat({ account: "plain" });
    await page.waitForTimeout(1500);
    check("no Expert mode switch", (await expertSwitch(page).count()) === 0);
    await page.evaluate(() => {
      window.localStorage.setItem("expertMode", "1");
      window.dispatchEvent(
        new CustomEvent("expert-mode-change", { detail: { enabled: true } }),
      );
    });
    await page.waitForTimeout(500);
    check(
      "the stored preference alone does not reveal the SQL",
      (await sqlToggle(page).count()) === 0,
    );
    check(
      "no table or run request is sent",
      !world.ledger.some((entry) => /properties|ad-hoc/.test(entry.path)),
    );
    await shot(page, "07-no-permission");
    await context.close();
  });

  await scenario("Administrator with the global permission", async () => {
    const { world, page, context } = await openChat({ account: "admin" });
    await expertSwitch(page).waitFor();
    check(
      "the global permission is enough; datasets are not read one by one",
      !world.ledger.some((entry) =>
        entry.path.includes("permissions.powerSearchDataset"),
      ),
    );
    await openSqlPanel(page);
    await run(page);
    await result(page).getByRole("table").waitFor();
    check("an administrator can run the query", true);
    await context.close();
  });

  await scenario("Result sizes", async () => {
    const { world, page, context } = await openChat({ account: "power" });
    await openSqlPanel(page);
    const cases = [
      ["LIMIT 0", "No rows returned.", 0],
      ["LIMIT 1", "1 row", 1],
      ["LIMIT 3", "3 rows", 3],
      ["LIMIT 50", "50 rows", 50],
      ["LIMIT 51", "First 50 rows", 50],
      ["", "First 50 rows", 50],
    ];
    for (const [limit, label, rows] of cases) {
      await runSql(page, `SELECT * FROM tmean ${limit}`.trim());
      await result(page).getByText(label, { exact: true }).waitFor();
      const more = result(page).getByRole("button", { name: /Show more/ });
      if (await more.count()) await more.click();
      const shown = await renderedRows(page);
      check(
        `${limit || "no LIMIT (5000 rows)"}: says "${label}" and renders ${rows} rows`,
        shown === rows,
        `${shown} rendered`,
      );
    }
    check(
      "every preview asks for 52 lines, never the whole result",
      world.previewLines.every((lines) => lines === 52),
      world.previewLines.join(","),
    );
    const started = Date.now();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      result(page).getByRole("button", { name: "Download CSV" }).click(),
    ]);
    const file = path.join(out, `5000-${download.suggestedFilename()}`);
    await download.saveAs(file);
    const lines = readFileSync(file, "utf8").trim().split("\n");
    check(
      "the CSV of a 5000-row result holds every row",
      lines.length === 5001,
      `${lines.length} lines, ${Date.now() - started} ms`,
    );

    await runSql(page, "SELECT * FROM observations_2023");
    const table = result(page).getByRole("table");
    const asReturned = [
      await table
        .getByRole("columnheader", { name: "sensor_01_reading", exact: true })
        .count(),
      await table.getByText("1991-01-01T01:00:00Z", { exact: true }).count(),
    ];
    check(
      "a wide result keeps column names and timestamps as returned",
      asReturned.every((count) => count === 1),
      asReturned.join(","),
    );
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
    await cardShot(page, "09-wide");
    await context.close();
  });

  for (const [name, viewport] of [
    ["desktop", DESKTOP],
    ["390 px", NARROW],
  ]) {
    await scenario(`Run reveals its result (${name})`, async () => {
      const { world, page, context } = await openChat(
        { account: "power" },
        viewport,
      );
      await openSqlPanel(page);
      await bringRunToBottom(page);
      check(
        "the Run button sits just above the chat input",
        await seen(runButton(page)),
      );
      await runButton(page).focus();
      await page.keyboard.press("Enter");
      await resultHeading(page).waitFor();
      await page.waitForTimeout(900);
      check(
        "the result heading and the Run button come into view",
        (await seen(resultHeading(page))) && (await seen(runButton(page))),
      );
      check(
        "focus stays on the Run button",
        await runButton(page).evaluate(
          (button) => document.activeElement === button,
        ),
      );
      const afterReveal = await scrollY(page);
      await result(page).getByRole("table").waitFor();
      await page.waitForTimeout(400);
      check(
        "the late preview does not move the page again",
        (await scrollY(page)) === afterReveal,
        `${afterReveal} -> ${await scrollY(page)}`,
      );
      await cardShot(page, `10-revealed-${viewport.width}`);
      await resultHeading(page).evaluate((heading) =>
        heading.scrollIntoView({ block: "center" }),
      );

      const beforeRerun = await scrollY(page);
      await runButton(page).click();
      await result(page).getByText("First 50 rows", { exact: true }).waitFor();
      check(
        "a re-run with the result in view does not scroll",
        (await scrollY(page)) === beforeRerun,
        `${beforeRerun} -> ${await scrollY(page)}`,
      );

      world.outcome = "slow";
      await bringRunToBottom(page);
      await runButton(page).click();
      await page.waitForTimeout(900);
      await page.mouse.move(viewport.width / 2, viewport.height / 2);
      await page.mouse.wheel(0, -500);
      await page.waitForTimeout(400);
      const userPosition = await scrollY(page);
      await result(page)
        .getByText("First 50 rows", { exact: true })
        .waitFor({ timeout: 20_000 });
      await page.waitForTimeout(400);
      check(
        "a manual scroll during a slow run is left alone",
        (await scrollY(page)) === userPosition,
        `${userPosition} -> ${await scrollY(page)}`,
      );
      await context.close();
    });
  }

  await scenario("Run reveals its result with reduced motion", async () => {
    const world = createWorld({ account: "power" });
    worlds.push(world);
    const { context, page } = await openContext(browser, world, {
      baseUrl,
      viewport: DESKTOP,
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${baseUrl}${CHAT_PATH}`, { timeout: 180_000 });
    await page.getByText("1991-01-01").first().waitFor({ timeout: 60_000 });
    await openSqlPanel(page);
    await bringRunToBottom(page);
    const before = await scrollY(page);
    await runButton(page).click();
    await resultHeading(page).waitFor();
    const at = [];
    for (let i = 0; i < 4; i += 1) {
      at.push(await scrollY(page));
      await page.waitForTimeout(60);
    }
    check(
      "the jump is instant, without a smooth scroll",
      at[0] > before && at.every((value) => value === at[0]),
      `${before} -> ${at.join(",")}`,
    );
    check("the result heading is in view", await seen(resultHeading(page)));
    await context.close();
  });

  await scenario("Narrow screen (390 px)", async () => {
    const { page, context } = await openChat({ account: "power" }, NARROW);
    await openSqlPanel(page);
    await run(page);
    await result(page).getByRole("table").waitFor();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    check("no horizontal page overflow", overflow <= 0, `${overflow}px`);
    await editor(page).fill(
      "SELECT station_id, name, latitude, longitude, elevation FROM stations WHERE operator = 'ARPAV - Agenzia Regionale per la Prevenzione e Protezione Ambientale del Veneto'",
    );
    const editorOverflow = await editor(page).evaluate((element) => {
      const scroller = element.closest(".cm-scroller");
      return scroller ? scroller.scrollWidth - scroller.clientWidth : 1;
    });
    check(
      "a long SQL line wraps inside the editor",
      editorOverflow <= 0,
      `${editorOverflow}px`,
    );
    await cardShot(page, "08b-narrow-long-line");
    const runBox = await runButton(page).boundingBox();
    check(
      "Run query stays within the screen",
      runBox !== null && runBox.x >= 0 && runBox.x + runBox.width <= 390,
    );
    await cardShot(page, "08-narrow");
    await context.close();
  });

  await scenario("Losing and regaining the grant", async () => {
    const { world, page, context } = await openChat({ account: "power" });
    await openSqlPanel(page);
    await editor(page).fill("SELECT * FROM tmean LIMIT 3");
    world.revoked = new Set([ERA5.id]);
    await runButton(page).click();
    await page.getByText("No power-search access to these datasets").waitFor();
    check("a refused run reads access again and explains the lost grant", true);
    check(
      "the Run button and the Expert mode switch are gone",
      (await runButton(page).count()) === 0 &&
        (await expertSwitch(page).count()) === 0,
    );
    await cardShot(page, "09-grant-lost");

    world.revoked = new Set();
    await page.getByRole("button", { name: "Check again" }).click();
    await expertSwitch(page).waitFor();
    check(
      "once the grant is back, Run returns with the edited SQL",
      (await editor(page).innerText()) === "SELECT * FROM tmean LIMIT 3" &&
        (await runButton(page).isEnabled()),
      await editor(page).innerText(),
    );
    await run(page);
    await result(page).getByRole("table").waitFor();
    check("and the query runs", true);
    await context.close();
  });

  await scenario(
    "The answer's datasets, not the current selection",
    async () => {
      const { world, page, context } = await openChat({
        account: "power",
        datasets: [ADIGE],
      });
      await openSqlPanel(page);
      const reads = world.ledger
        .filter((entry) => entry.path.includes("/properties"))
        .map((entry) => entry.path);
      check(
        "tables come from the datasets the question was asked about",
        reads.some((read) => read.includes(ERA5.id)),
        `${reads.length} reads`,
      );
      check(
        "tmean binds to ERA5-Land although only Adige is selected now",
        (await tableRow(page, "tmean")
          .getByText(/Not found|Found in/)
          .count()) === 0,
      );
      await run(page);
      await result(page).getByRole("table").waitFor();
      check(
        "the run's arguments name ERA5-Land",
        world.evaluations
          .at(-1)
          .arguments.every((arg) => arg.datasetId === ERA5.id),
      );
      await context.close();
    },
  );

  await scenario(
    "An earlier answer whose dataset grant is missing",
    async () => {
      const { world, page, context } = await openChat({
        account: "power",
        datasets: [ADIGE],
      });
      world.revoked.add(ERA5.id);
      await expertSwitch(page).click();
      await sqlToggle(page).click();
      await page
        .getByText("No power-search access to these datasets")
        .waitFor();
      check(
        "the active selection grant does not let the user run SQL on an earlier dataset",
        (await runButton(page).count()) === 0 && world.evaluations.length === 0,
      );
      await context.close();
    },
  );

  await scenario(
    "Only a single SELECT can be submitted from Chat",
    async () => {
      const { world, page, context } = await openChat({ account: "power" });
      await openSqlPanel(page);
      const sql = editor(page);
      for (const draft of [
        "DELETE FROM tmean",
        "SELECT * FROM tmean; SELECT * FROM tmin",
      ]) {
        await sql.fill(draft);
        await page.getByText(/^Run a single SELECT that reads data/).waitFor();
        await sql.press("ControlOrMeta+Enter");
        check(
          "Run and the editor shortcut do not submit this statement",
          (await runButton(page).isDisabled()) &&
            world.evaluations.length === 0,
        );
      }
      await context.close();
    },
  );

  await scenario("Table autocomplete in Chat", async () => {
    const { world, page, context } = await openChat({
      account: "power",
      collections: [
        {
          id: "c011ec71-0000-4000-8000-000000000001",
          name: "ARPAV only",
          datasets: [ARPAV],
          datasetCount: 1,
        },
      ],
    });
    await openSqlPanel(page);
    const sql = editor(page);
    const original = await sql.innerText();
    const list = page.getByRole("listbox", { name: "Tables" });
    const options = list.getByRole("option");
    const propertyReads = () =>
      world.ledger.filter((entry) => entry.path.includes("/properties")).length;
    await sql.fill("SELECT * FROM ");
    await sql.press("End");
    await page.keyboard.type("@");
    await list.waitFor({ timeout: 5000 });
    check(
      "@ opens a list of tables without column names",
      (await options.count()) >= 7 &&
        !(await list.innerText()).includes("station_id"),
    );
    const reads = propertyReads();
    await page.keyboard.type("station");
    await options
      .filter({ hasText: ERA5.name })
      .first()
      .waitFor({ state: "hidden" });
    check(
      "typing filters locally to the two matching tables, with dataset names",
      (await options.count()) === 2 &&
        propertyReads() === reads &&
        (await options.first().innerText()).includes(ARPAV.name) &&
        (await options.nth(1).innerText()).includes(ADIGE.name),
    );
    await page.keyboard.press("ArrowDown");
    check(
      "the focused editor exposes the active option to assistive technology",
      (await sql.getAttribute("aria-activedescendant")) ===
        (await options.nth(1).getAttribute("id")),
    );
    await shot(page, "13-table-autocomplete");
    await page.keyboard.press("Enter");
    await list.waitFor({ state: "hidden" });
    check(
      "accepting the second option inserts a readable name with no IDs",
      (await sql.innerText()) === 'SELECT * FROM "stations"',
    );
    await page.keyboard.type(" LIMIT 3");
    await run(page);
    await result(page).getByRole("table").waitFor();
    const request = world.evaluations.at(-1);
    check(
      "the second option sends its exact dataset and file IDs to evaluate",
      request.query === 'SELECT * FROM {{arg1}} AS "stations" LIMIT 3' &&
        request.arguments.length === 1 &&
        request.arguments[0].datasetId === ADIGE.id &&
        request.arguments[0].fileObjectId === FILES.adigeStations,
      JSON.stringify(request),
    );
    await cardShot(page, "13b-table-autocomplete-result");
    await sql.fill("SELECT * FROM ");
    await sql.press("End");
    await page.keyboard.type("@station");
    await options.filter({ hasText: ARPAV.name }).click();
    await page.keyboard.type(" a JOIN @station");
    await options.filter({ hasText: ADIGE.name }).click();
    await page.keyboard.type(" b ON a.station_id = b.station_id LIMIT 3");
    await run(page);
    await result(page).getByRole("table").waitFor();
    const join = world.evaluations.at(-1);
    check(
      "two same-name completions in one query bind separately",
      join.query.includes("FROM {{arg1}} a JOIN {{arg2}} b") &&
        join.arguments.map((arg) => arg.fileObjectId).join(",") ===
          [FILES.arpavStations, FILES.adigeStations].join(","),
      JSON.stringify(join),
    );
    await page.getByRole("button", { name: "Collections" }).click();
    await page.getByText("ARPAV only", { exact: true }).click();
    await page
      .getByText(
        "This table is no longer available. Choose it again in the SQL.",
      )
      .waitFor();
    const numberOfRuns = world.evaluations.length;
    await sql.focus();
    await page.keyboard.press("ControlOrMeta+Enter");
    check(
      "removing the picked dataset blocks its ID even though the answer still used it",
      (await runButton(page).isDisabled()) &&
        world.evaluations.length === numberOfRuns,
    );
    await page.getByRole("button", { name: "Reset to original" }).click();
    check(
      "reset restores the original SQL and clears the completion",
      (await sql.innerText()) === original,
    );
    await sql.fill("SELECT * FROM tmean -- JOIN ");
    await sql.press("End");
    await page.keyboard.type("@station");
    check(
      "@ inside a SQL comment does not open suggestions",
      (await list.count()) === 0,
    );
    await sql.fill("SELECT * FROM tmean JOIN ");
    await sql.press("End");
    await page.keyboard.type("@");
    await list.waitFor();
    await page.keyboard.type("no_match");
    await list.waitFor({ state: "hidden" });
    check(
      "a partial mention without matches cannot run",
      (await list.count()) === 0 && (await runButton(page).isDisabled()),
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

  await scenario("One file exposed by two selected datasets", async () => {
    const { world, page, context } = await openChat({
      properties: {
        ...PROPERTIES,
        [ADIGE.id]: {
          ...PROPERTIES[ADIGE.id],
          distributions: PROPERTIES[ADIGE.id].distributions.map((file) =>
            file.id === FILES.adigeStations
              ? { ...file, id: FILES.arpavStations }
              : file,
          ),
        },
      },
    });
    await openSqlPanel(page);
    const sql = editor(page);
    const stations = page
      .getByRole("listbox", { name: "Tables" })
      .getByRole("option")
      .filter({ hasText: "stations.csv" });
    const chooseStations = async (secondDataset) => {
      await sql.fill("SELECT * FROM ");
      await sql.press("End");
      await page.keyboard.type("@station");
      await stations.filter({ hasText: ARPAV.name }).click();
      await page.keyboard.type(" a JOIN @station");
      await stations.filter({ hasText: secondDataset.name }).click();
      await page.keyboard.type(" b ON a.station_id = b.station_id");
    };

    await chooseStations(ADIGE);
    await page
      .getByText(
        "This query uses the same table from different sources. Use one dataset and connection for that table.",
      )
      .waitFor();
    await page.keyboard.press("ControlOrMeta+Enter");
    check(
      "two dataset contexts for one file disable Run and send no request",
      (await runButton(page).isDisabled()) && world.evaluations.length === 0,
    );

    await chooseStations(ARPAV);
    await run(page);
    await result(page).getByRole("table").waitFor();
    const request = world.evaluations.at(-1);
    check(
      "a self-join within one dataset uses the same argument twice",
      request.query.includes("FROM {{arg1}} a JOIN {{arg1}} b") &&
        request.arguments.length === 1 &&
        request.arguments[0].datasetId === ARPAV.id &&
        request.arguments[0].fileObjectId === FILES.arpavStations,
      JSON.stringify(request),
    );
    await context.close();
  });

  await scenario("Table autocomplete on a narrow touch screen", async () => {
    const { world, page, context } = await openChat(
      { account: "power", datasets: [ADIGE] },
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
      .getByRole("listbox", { name: "Tables" })
      .getByRole("option");
    const station = options.filter({ hasText: "stations.csv" });
    await station.waitFor({ timeout: 5000 });
    check(
      "only the current dataset appears even when the answer used other datasets",
      (await options.count()) === 2 &&
        (await options.allTextContents()).every((name) =>
          name.includes(ADIGE.name),
        ),
    );
    const optionBox = await station.boundingBox();
    check(
      "the autocomplete options fit the narrow viewport and are reachable",
      (await seen(station)) &&
        optionBox.height >= 44 &&
        optionBox.x >= 0 &&
        optionBox.x + optionBox.width <= NARROW.width,
      JSON.stringify(optionBox),
    );
    await shot(page, "14-table-autocomplete-mobile");
    await station.tap();
    await run(page);
    await result(page).getByRole("table").waitFor();
    check(
      "tapping a table on a 390px screen runs the selected table",
      world.evaluations.at(-1).arguments[0].fileObjectId ===
        FILES.adigeStations,
    );
    await context.close();
  });

  await scenario("No dataset selected", async () => {
    const admin = await openChat({
      account: "admin",
      datasets: [],
      questionDatasets: [],
    });
    await expertSwitch(admin.page).waitFor();
    await expertSwitch(admin.page).click();
    await sqlToggle(admin.page).click();
    await admin.page
      .getByText("No dataset selected. Select the datasets this query reads.")
      .waitFor();
    check(
      "an administrator keeps Expert mode, but Run waits for a dataset",
      await runButton(admin.page).isDisabled(),
    );
    await cardShot(admin.page, "10-no-datasets-admin");
    await admin.context.close();

    const power = await openChat({
      account: "power",
      datasets: [],
      questionDatasets: [],
    });
    await power.page.waitForTimeout(1500);
    check(
      "a dataset-level power user has no grant to show without datasets",
      (await expertSwitch(power.page).count()) === 0,
    );
    await power.context.close();
  });

  const propertyReads = worlds
    .flatMap((world) => world.ledger)
    .filter((entry) => entry.path.includes("/properties"));
  check(
    "table lists never ask for a contentUrl (connection strings)",
    propertyReads.length > 0 &&
      propertyReads.every((entry) => !/contentUrl/i.test(entry.path)),
    `${propertyReads.length} reads`,
  );

  const escaped = worlds.flatMap((world) => world.escaped);
  check(
    "no request left the machine",
    escaped.length === 0,
    escaped.join(", "),
  );
  const unhandled = [...new Set(worlds.flatMap((world) => world.unhandled))];
  console.log(
    `Answered as empty (not used by this feature): ${unhandled.join(", ")}`,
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
