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
      const autoMatched = tableRow(page, "tmean");
      check(
        "a unique match shows its selected table and dataset before Run",
        (await autoMatched
          .getByRole("button", { name: "tmean" })
          .isVisible()) &&
          (await autoMatched.getByText(ERA5.name).isVisible()) &&
          (await runButton(page).isEnabled()) &&
          world.evaluations.length === 0,
      );
      await shot(page, "01-chat-expert-mode");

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
      const before = world.ledger.length;
      await page.keyboard.press("ControlOrMeta+Enter");
      await result(page).getByRole("table").waitFor();
      const request = world.evaluations.at(-1);
      check(
        "evaluate gets placeholders with aliases and bound arguments",
        request.query.includes("FROM {{arg1}} AS tmean") &&
          request.query.includes("JOIN {{arg2}} AS tmin") &&
          request.arguments[0].datasetId === ERA5.id &&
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

      const matched = tableRow(page, "tmean");
      await matched.getByRole("button", { name: "tmean" }).click();
      await page.getByRole("button", { name: "observations_2023.csv" }).click();
      check(
        "the matched source can be changed to another selected dataset",
        (await matched
          .getByRole("button", { name: "observations_2023.csv" })
          .isVisible()) && (await matched.getByText(ARPAV.name).isVisible()),
      );
      await run(page);
      await result(page).getByRole("table").waitFor();
      const changed = world.evaluations.at(-1).arguments[0];
      check(
        "the changed source posts the new dataset and file IDs",
        changed.datasetId === ARPAV.id &&
          changed.fileObjectId === FILES.arpavObservations,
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
          .getByText(/Not found in the selected datasets/)
          .count()) === 1 && (await runButton(page).isDisabled()),
      );
      await page.getByRole("button", { name: "Reset to original" }).click();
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
      world.outcome = "preview-fails";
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
    const { page, context } = await openChat({ account: "power" });
    await openSqlPanel(page);
    await runSql(page, "SELECT * FROM tmean");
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
      `${lines.length} lines`,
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
    "An earlier answer uses only the current datasets",
    async () => {
      const { world, page, context } = await openChat({
        account: "power",
        datasets: [ADIGE],
      });
      await openSqlPanel(page);
      const reads = world.ledger.filter((entry) =>
        entry.path.includes("/properties"),
      );
      check(
        "the earlier answer loads tables from the current selection only",
        reads.length > 0 && reads.every(({ path }) => path.includes(ADIGE.id)),
        reads.map(({ path }) => path).join(", "),
      );
      await editor(page).press("ControlOrMeta+Enter");
      check(
        "a missing source asks the user to add its dataset and blocks both ways to run",
        (await tableRow(page, "tmean")
          .getByText(/Add the dataset that contains this table/)
          .isVisible()) &&
          (await runButton(page).isDisabled()) &&
          world.evaluations.length === 0,
      );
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
    await station.tap();
    await run(page);
    await result(page).getByRole("table").waitFor();
    check(
      "tapping a table on a 390px screen runs the selected table",
      world.evaluations.at(-1).arguments[0].fileObjectId ===
        FILES.adigeStations,
    );
    check(
      "the result fits a narrow screen",
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    await shot(page, "narrow-result");
    await context.close();
  });

  await scenario("No dataset selected", async () => {
    const admin = await openChat({
      account: "admin",
      datasets: [],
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
    await admin.context.close();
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
