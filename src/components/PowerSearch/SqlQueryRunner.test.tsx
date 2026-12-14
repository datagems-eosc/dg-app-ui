import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  EvaluateOutcome,
  PowerSearchGateway,
  PreviewOutcome,
  TablesOutcome,
} from "@/lib/powerSearch/gateway";
import type { QueryableTable } from "@/lib/powerSearch/tables";
import { SqlQueryRunner } from "./SqlQueryRunner";
import type { PowerSearchAccess } from "./usePowerSearchAccess";

const saveOriginalFile = vi.hoisted(() => vi.fn());
vi.mock("@/lib/fileDownload", () => ({ saveOriginalFile }));
vi.mock("@/components/ui/SqlEditor", () => import("@ui/SqlEditor.testStub"));

const table = (
  datasetId: string,
  datasetName: string,
  name: string,
  extra: Partial<QueryableTable> = {},
): QueryableTable => ({
  key: `${datasetId}/${name}-id`,
  datasetId,
  datasetName,
  fileObjectId: `${name}-id`,
  name,
  kind: "csv",
  sqlNames: [name],
  columns: null,
  ...extra,
});

const TMEAN = table("era5", "Era5land", "tmean", {
  kind: "database",
  databaseConnectionId: "conn",
});
const STATIONS_METEO = table("meteo", "Meteo stations", "stations");
const STATIONS_HYDRO = table("hydro", "Hydro stations", "stations");

const TABLES: Record<string, QueryableTable[]> = {
  era5: [TMEAN],
  meteo: [STATIONS_METEO],
  hydro: [STATIONS_HYDRO],
};

function fakeGateway({
  evaluate = { kind: "ran", id: "run-1" },
  preview = {
    kind: "read",
    table: { columns: ["day", "t2m"], rows: [["1991-01-01", "4.2"]] },
  },
}: {
  evaluate?: EvaluateOutcome;
  preview?: PreviewOutcome;
} = {}) {
  return {
    readGlobalAccess: vi.fn(),
    readDatasetAccess: vi.fn(),
    readTables: vi.fn(
      async (id: string): Promise<TablesOutcome> => ({
        kind: "read",
        tables: TABLES[id] ?? [],
      }),
    ),
    evaluate: vi.fn(async () => evaluate),
    preview: vi.fn(async (_id: string, _lines: number) => preview),
    download: vi.fn(async () => new Blob(["day,t2m\n"])),
  } satisfies PowerSearchGateway;
}

const GRANTED: PowerSearchAccess = { status: "granted", scope: "datasets" };

const renderRunner = (
  sql: string,
  datasetIds: string[],
  gateway = fakeGateway(),
) => {
  const onRefused = vi.fn();
  const runner = (ids: string[], access: PowerSearchAccess) => (
    <SqlQueryRunner
      sql={sql}
      datasetIds={ids}
      gateway={gateway}
      access={access}
      onRefused={onRefused}
    />
  );
  const view = render(runner(datasetIds, GRANTED));
  return {
    gateway,
    onRefused,
    user: userEvent.setup(),
    rerender: (ids: string[], access: PowerSearchAccess = GRANTED) =>
      view.rerender(runner(ids, access)),
    unmount: view.unmount,
  };
};

const runButton = () => screen.getByRole("button", { name: "Run query" });
/** Every table bound: the one-line "Reads from" with its Change button. */
const tablesBound = () => screen.findByRole("button", { name: "Change" });

beforeEach(() => {
  saveOriginalFile.mockReset();
});

describe("SqlQueryRunner", () => {
  it("runs the bound query and shows the preview apart from the answer, with a CSV download", async () => {
    const { gateway, user } = renderRunner("SELECT * FROM tmean", ["era5"]);

    const line = (await tablesBound()).parentElement;
    expect(line).toHaveTextContent(/Reads from\s*tmean\s*·\s*Era5land/);
    await user.click(runButton());

    expect(gateway.evaluate).toHaveBeenCalledWith(
      {
        query: "SELECT * FROM {{arg1}} AS tmean",
        arguments: [
          {
            argName: "arg1",
            datasetId: "era5",
            fileObjectId: "tmean-id",
            databaseConnectionId: "conn",
          },
        ],
      },
      expect.any(AbortSignal),
    );
    const result = await screen.findByRole("region", { name: "Run result" });
    expect(result).not.toHaveAttribute("aria-live");
    expect(await within(result).findByText("1 Jan 1991")).toBeInTheDocument();
    expect(within(result).getByRole("status")).toHaveTextContent(
      "Query ran: 1 row.",
    );
    expect(
      within(result).getByText(/^Not saved to the conversation/),
    ).toBeInTheDocument();

    await user.click(
      within(result).getByRole("button", { name: "Download CSV" }),
    );
    await waitFor(() =>
      expect(saveOriginalFile).toHaveBeenCalledWith(
        expect.any(Blob),
        "query-result-run-1.csv",
      ),
    );
  });

  it("hides a previous result and download once access is denied", async () => {
    const { user, rerender } = renderRunner("SELECT * FROM tmean", ["era5"]);
    await tablesBound();
    await user.click(runButton());
    await screen.findByText("1 Jan 1991");
    rerender(["era5"], { status: "denied", reason: "not-granted" });
    expect(screen.getByText(/Ask an administrator/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Run result" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download CSV" })).toBeNull();
  });

  it("keeps Run query focusable while the query runs, and ignores a second press", async () => {
    let finish: (outcome: EvaluateOutcome) => void = () => {};
    const gateway = {
      ...fakeGateway(),
      evaluate: vi.fn(
        () =>
          new Promise<EvaluateOutcome>((resolve) => {
            finish = resolve;
          }),
      ),
    };
    const { user } = renderRunner("SELECT * FROM tmean", ["era5"], gateway);
    await tablesBound();
    runButton().focus();
    act(() => {
      runButton().click();
      runButton().click();
    });

    expect(runButton()).toHaveAttribute("aria-busy", "true");
    expect(runButton()).toHaveFocus();
    expect(runButton()).toHaveAttribute("aria-disabled", "true");
    await user.click(runButton());
    expect(gateway.evaluate).toHaveBeenCalledTimes(1);

    finish({ kind: "ran", id: "run-1" });
    await screen.findByText("1 Jan 1991");
    expect(runButton()).not.toHaveAttribute("aria-disabled");
  });

  it("discards a pending CSV if the answer is unmounted", async () => {
    let complete: (file: Blob) => void = () => {};
    const gateway = {
      ...fakeGateway(),
      download: vi.fn(
        () =>
          new Promise<Blob>((resolve) => {
            complete = resolve;
          }),
      ),
    };
    const { user, unmount } = renderRunner(
      "SELECT * FROM tmean",
      ["era5"],
      gateway,
    );
    await tablesBound();
    await user.click(runButton());
    await user.click(
      await screen.findByRole("button", { name: "Download CSV" }),
    );
    expect(gateway.download).toHaveBeenCalledOnce();
    unmount();
    await act(async () => complete(new Blob(["day\n"])));
    expect(saveOriginalFile).not.toHaveBeenCalled();
  });

  it.each(["re-enter", "reset"])(
    "requires a fresh manual table choice after %s",
    async (action) => {
      const { user, gateway } = renderRunner("SELECT * FROM stations", [
        "meteo",
        "hydro",
      ]);
      const row = await screen.findByRole("group", { name: "Table stations" });
      expect(row).toHaveTextContent(
        "stations is in 2 selected datasets: Meteo stations and Hydro stations. Choose one.",
      );
      expect(runButton()).toBeDisabled();
      await user.click(
        within(row).getByRole("button", { name: "Choose a table" }),
      );
      await user.click(screen.getAllByRole("button", { name: "stations" })[1]);
      expect(runButton()).toBeEnabled();
      const editor = screen.getByRole("textbox", { name: "SQL" });
      if (action === "re-enter") {
        await user.clear(editor);
        await user.type(editor, "SELECT * FROM stations");
      } else {
        await user.type(editor, " LIMIT 3");
        await user.click(
          screen.getByRole("button", { name: "Reset to original" }),
        );
      }
      expect(runButton()).toBeDisabled();
      expect(gateway.evaluate).not.toHaveBeenCalled();
    },
  );

  it("guides the user when a table is missing or the SQL has no table yet", async () => {
    const { user } = renderRunner("SELECT * FROM rainfall", ["era5"]);
    const row = await screen.findByRole("group", { name: "Table rainfall" });
    expect(row).toHaveTextContent("rainfall isn’t in your selected datasets.");
    expect(runButton()).toBeDisabled();
    expect(
      screen.getByText("To run, add the dataset that holds rainfall."),
    ).toBeVisible();

    const editor = screen.getByRole("textbox", { name: "SQL" });
    await user.clear(editor);
    expect(editor).toHaveAccessibleDescription(
      expect.stringContaining("@ picks a table · . picks a column"),
    );
    expect(screen.getByRole("region", { name: "Tables" })).toHaveTextContent(
      "No table in the SQL yet. Type @ after FROM or JOIN to pick a table from your selected datasets.",
    );
    expect(runButton()).toBeDisabled();
  });

  it("names the table still to choose next to Run", async () => {
    renderRunner("SELECT * FROM stations", ["meteo", "hydro"]);
    await screen.findByRole("group", { name: "Table stations" });
    expect(
      screen.getByText("To run, choose a table for stations."),
    ).toBeVisible();
  });

  it("says a returned result couldn't be shown, under the result title", async () => {
    const gateway = fakeGateway({
      preview: { kind: "read", table: { columns: [], rows: [["x"]] } },
    });
    const { user } = renderRunner("SELECT * FROM tmean", ["era5"], gateway);
    await tablesBound();
    await user.click(runButton());
    const result = await screen.findByRole("region", { name: "Run result" });
    expect(
      await within(result).findByText(
        "The result couldn't be shown. Download CSV gets it.",
      ),
    ).toBeVisible();
    expect(
      within(result).getByRole("heading", { name: "Run result" }),
    ).toBeVisible();
  });

  it("keeps both columns of a result with a repeated column name", async () => {
    const gateway = fakeGateway({
      preview: {
        kind: "read",
        table: {
          columns: ["day", "tmean", "tmean"],
          rows: [["1991-01-01", "4.2", "7.5"]],
        },
      },
    });
    const { user } = renderRunner("SELECT * FROM tmean", ["era5"], gateway);
    await tablesBound();
    await user.click(runButton());
    const result = await screen.findByRole("region", { name: "Run result" });
    expect(await within(result).findByText("4.2")).toBeVisible();
    expect(within(result).getByText("7.5")).toBeVisible();
  });

  it("requires a deliberate choice from the readable tables when another dataset's list is unreadable", async () => {
    const gateway = fakeGateway();
    gateway.readTables.mockImplementation(async (id) =>
      id === "meteo"
        ? { kind: "read", tables: [STATIONS_METEO] }
        : { kind: "failed" },
    );
    const { user } = renderRunner(
      "SELECT * FROM stations",
      ["meteo", "hydro"],
      gateway,
    );
    const row = await screen.findByRole("group", { name: "Table stations" });
    expect(runButton()).toBeDisabled();
    await user.click(
      within(row).getByRole("button", { name: "Choose a table" }),
    );
    await user.click(screen.getByRole("button", { name: "stations" }));
    await user.click(runButton());
    expect(gateway.evaluate).toHaveBeenCalledWith(
      expect.objectContaining({
        arguments: [expect.objectContaining({ datasetId: "meteo" })],
      }),
      expect.any(AbortSignal),
    );
  });

  it.each([
    {
      kind: "refused",
      title: "No access to run this query",
      announcement: "Query refused: no access.",
      rechecks: 1,
    },
    {
      kind: "signed-out",
      title: "Your session has ended",
      announcement: "Query not run: your session has ended.",
      rechecks: 0,
    },
  ] as const)(
    "explains a $kind run and rechecks access only on refusal",
    async ({ kind, title, announcement, rechecks }) => {
      const { user, onRefused } = renderRunner(
        "SELECT * FROM tmean",
        ["era5"],
        fakeGateway({ evaluate: { kind } }),
      );
      await tablesBound();
      await user.click(runButton());
      expect(await screen.findByText(title)).toBeInTheDocument();
      const result = screen.getByRole("region", { name: "Run result" });
      expect(within(result).getByRole("status")).toHaveTextContent(
        announcement,
      );
      expect(onRefused).toHaveBeenCalledTimes(rechecks);
    },
  );

  it("keeps the reference of a run the service gave no reason for in the error details", async () => {
    const { user } = renderRunner(
      "SELECT t.x FROM tmean t",
      ["era5"],
      fakeGateway({
        evaluate: {
          kind: "failed",
          reason: null,
          reference: "b985fe9c-0c2b-40ba-be09-64edafac8454",
        },
      }),
    );
    await tablesBound();
    await user.click(runButton());
    const result = await screen.findByRole("region", { name: "Run result" });
    expect(
      await within(result).findByText(
        /The service didn't say why\. Check the SQL and the limits above, then try again\./,
      ),
    ).toBeInTheDocument();
    expect(result).not.toHaveTextContent("b985fe9c");

    await user.click(
      within(result).getByRole("button", { name: "Show error details" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Error details" });
    expect(dialog).toHaveTextContent(
      "Reference: b985fe9c-0c2b-40ba-be09-64edafac8454",
    );
  });

  it("keeps the reference behind the limit hint when the SQL trips a known limit", async () => {
    const { user } = renderRunner(
      "SELECT * FROM tmean",
      ["era5"],
      fakeGateway({
        evaluate: { kind: "failed", reason: null, reference: "abc-123" },
      }),
    );
    await tablesBound();
    await user.click(runButton());
    const result = await screen.findByRole("region", { name: "Run result" });
    expect(
      await within(result).findByText(
        /SELECT \* isn't supported yet: list the columns you need\./,
      ),
    ).toBeInTheDocument();
    await user.click(
      within(result).getByRole("button", { name: "Show error details" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Error details" }),
    ).toHaveTextContent("Reference: abc-123");
  });

  it("shows the service's own reason without error details", async () => {
    const { user } = renderRunner(
      "SELECT t.x FROM tmean t",
      ["era5"],
      fakeGateway({
        evaluate: {
          kind: "failed",
          reason: "Column x does not exist.",
          reference: "abc-123",
        },
      }),
    );
    await tablesBound();
    await user.click(runButton());
    const result = await screen.findByRole("region", { name: "Run result" });
    expect(
      await within(result).findByText("Column x does not exist."),
    ).toBeInTheDocument();
    expect(
      within(result).queryByRole("button", { name: "Show error details" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the chain of user messages behind the service's reason", async () => {
    const { user } = renderRunner(
      "SELECT t.x FROM tmean t",
      ["era5"],
      fakeGateway({
        evaluate: {
          kind: "failed",
          reason: "UNION is not supported.",
          reference: "corr-new",
          chain: [
            {
              message:
                "The request could not be completed because a platform service failed.",
              correlationId: "corr-new",
            },
            { message: "UNION is not supported." },
          ],
        },
      }),
    );
    await tablesBound();
    await user.click(runButton());
    const result = await screen.findByRole("region", { name: "Run result" });
    expect(
      await within(result).findByText(/UNION is not supported\./),
    ).toBeInTheDocument();
    await user.click(
      within(result).getByRole("button", { name: "Show error details" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Error details" });
    expect(dialog).toHaveTextContent(
      "The request could not be completed because a platform service failed.",
    );
    expect(dialog).toHaveTextContent("Reference: corr-new");
    expect(dialog).toHaveTextContent("UNION is not supported.");
  });

  it("offers the reference of a single user message from the service", async () => {
    const { user } = renderRunner(
      "SELECT t.x FROM tmean t",
      ["era5"],
      fakeGateway({
        evaluate: {
          kind: "failed",
          reason:
            "The request could not be completed because a platform service failed.",
          reference: "924cb525-fdb6-4049-ac05-79c5a28f077b",
          genericReason: true,
          chain: [
            {
              message:
                "The request could not be completed because a platform service failed.",
              correlationId: "924cb525-fdb6-4049-ac05-79c5a28f077b",
            },
          ],
        },
      }),
    );
    await tablesBound();
    await user.click(runButton());
    const result = await screen.findByRole("region", { name: "Run result" });
    await user.click(
      await within(result).findByRole("button", {
        name: "Show error details",
      }),
    );
    expect(
      screen.getByRole("dialog", { name: "Error details" }),
    ).toHaveTextContent("Reference: 924cb525-fdb6-4049-ac05-79c5a28f077b");
  });

  it("prefers the limit hint to the Gateway's generic message", async () => {
    const { user } = renderRunner(
      "SELECT * FROM tmean",
      ["era5"],
      fakeGateway({
        evaluate: {
          kind: "failed",
          reason:
            "The request could not be completed because a platform service failed.",
          reference: "corr-wrapper",
          genericReason: true,
          chain: [
            {
              message:
                "The request could not be completed because a platform service failed.",
              correlationId: "corr-wrapper",
            },
          ],
        },
      }),
    );
    await tablesBound();
    await user.click(runButton());
    const result = await screen.findByRole("region", { name: "Run result" });
    expect(
      await within(result).findByText(
        /SELECT \* isn't supported yet: list the columns you need\./,
      ),
    ).toBeInTheDocument();
    expect(result).not.toHaveTextContent("a platform service failed");
    await user.click(
      within(result).getByRole("button", { name: "Show error details" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Error details" }),
    ).toHaveTextContent("Reference: corr-wrapper");
  });

  it("keeps a specific service message over the limit hint", async () => {
    const { user } = renderRunner(
      "SELECT * FROM tmean",
      ["era5"],
      fakeGateway({
        evaluate: {
          kind: "failed",
          reason: "Column tmean.x does not exist.",
          reference: "corr-cause",
          genericReason: false,
        },
      }),
    );
    await tablesBound();
    await user.click(runButton());
    const result = await screen.findByRole("region", { name: "Run result" });
    expect(
      await within(result).findByText("Column tmean.x does not exist."),
    ).toBeInTheDocument();
    expect(result).not.toHaveTextContent("SELECT * isn't supported yet");
  });

  it("shows the generic message without error details when no reference came back", async () => {
    const { user } = renderRunner(
      "SELECT t.x FROM tmean t",
      ["era5"],
      fakeGateway({
        evaluate: { kind: "failed", reason: null, reference: null },
      }),
    );
    await tablesBound();
    await user.click(runButton());
    const result = await screen.findByRole("region", { name: "Run result" });
    expect(
      await within(result).findByText(
        "The service didn't say why. Check the SQL and the limits above, then try again.",
      ),
    ).toBeInTheDocument();
    expect(
      within(result).queryByRole("button", { name: "Show error details" }),
    ).not.toBeInTheDocument();
  });

  it("never binds against the previous selection's tables", async () => {
    let release: () => void = () => {};
    const gateway = fakeGateway();
    const { rerender } = renderRunner("SELECT * FROM tmean", ["era5"], gateway);
    await tablesBound();
    expect(runButton()).toBeEnabled();

    gateway.readTables.mockImplementation(
      (id: string) =>
        new Promise((resolve) => {
          release = () =>
            resolve({ kind: "read" as const, tables: TABLES[id] ?? [] });
        }),
    );
    rerender(["meteo"]);
    expect(runButton()).toBeDisabled();
    expect(screen.getByText("Loading tables…")).toBeInTheDocument();
    release();
    const row = await screen.findByRole("group", { name: "Table tmean" });
    expect(row).toHaveTextContent("tmean isn’t in your selected datasets.");
    expect(runButton()).toBeDisabled();
  });

  describe("tells a complete result from a cut preview", () => {
    const rows = (count: number) =>
      Array.from({ length: count }, (_, index) => [`row-${index + 1}`]);
    /** A result of `total` rows, previewed with or without the header counted as a line. */
    const previewOf = (total: number, headerCounted: boolean) =>
      vi.fn(
        async (_id: string, lines: number): Promise<PreviewOutcome> => ({
          kind: "read",
          table: {
            columns: ["id"],
            rows: rows(Math.min(total, headerCounted ? lines - 1 : lines)),
          },
        }),
      );

    const runWith = async (preview: ReturnType<typeof previewOf>) => {
      const gateway = { ...fakeGateway(), preview };
      const { user } = renderRunner("SELECT * FROM tmean", ["era5"], gateway);
      await tablesBound();
      await user.click(runButton());
      return screen.findByRole("region", { name: "Run result" });
    };

    it("shows a complete result for 0 rows", async () => {
      const result = await runWith(previewOf(0, true));
      expect(
        await within(result).findByText("No rows returned."),
      ).toBeInTheDocument();
    });

    it("shows a complete result for 500 rows", async () => {
      const result = await runWith(previewOf(500, true));
      expect(
        await within(result).findByTestId("answer-panel-title"),
      ).toHaveTextContent(/^Run result · 500 rows/);
      expect(
        within(result).getByTestId("answer-panel-title"),
      ).not.toHaveTextContent("first 500");
    });

    it.each([true, false])(
      "shows only the first 500 of a larger result (header counted: %s)",
      async (headerCounted) => {
        const result = await runWith(previewOf(5000, headerCounted));
        expect(
          await within(result).findByTestId("answer-panel-title"),
        ).toHaveTextContent(/^Run result · first 500 rows ·/);
        expect(within(result).getByText("row-500")).toBeInTheDocument();
        expect(within(result).queryByText("row-501")).toBeNull();
        expect(
          within(result).getByText(
            "Not saved to the conversation. Download CSV gets the full result; the table and chart show the first 500 rows.",
          ),
        ).toBeInTheDocument();
      },
    );
  });

  it("marks a late preview as outdated after editing the SQL", async () => {
    let finish: (outcome: PreviewOutcome) => void = () => {};
    const gateway = fakeGateway();
    gateway.preview.mockImplementationOnce(
      () =>
        new Promise<PreviewOutcome>((resolve) => {
          finish = resolve;
        }),
    );
    const { user } = renderRunner("SELECT * FROM tmean", ["era5"], gateway);
    await tablesBound();
    await user.click(runButton());
    await screen.findByText("Loading the preview…");

    const editor = screen.getByRole("textbox", { name: "SQL" });
    await user.type(editor, " LIMIT 5");
    finish({
      kind: "read",
      table: { columns: ["day"], rows: [["1991-01-01"]] },
    });
    await screen.findByText("1 Jan 1991");
    expect(
      screen.getByText("The SQL changed since this run."),
    ).toBeInTheDocument();
  });

  it("runs a WITH query, binding only its real tables", async () => {
    const { gateway, user } = renderRunner(
      "WITH weather AS (SELECT w.t FROM tmean w) SELECT weather.t FROM weather",
      ["era5"],
    );
    await tablesBound();
    expect(runButton()).toBeEnabled();
    await user.click(runButton());
    expect(gateway.evaluate).toHaveBeenCalledWith(
      expect.objectContaining({
        query:
          "WITH weather AS (SELECT w.t FROM {{arg1}} w) SELECT weather.t FROM weather",
      }),
      expect.any(AbortSignal),
    );
  });

  it("warns about SELECT * before running and explains a reasonless failure with it", async () => {
    const { user } = renderRunner(
      "SELECT * FROM tmean",
      ["era5"],
      fakeGateway({
        evaluate: { kind: "failed", reason: null, reference: "abc" },
      }),
    );
    await tablesBound();
    expect(
      screen.getByText(
        "SELECT * isn't supported yet. List the columns you need.",
      ),
    ).toBeVisible();
    await user.click(runButton());
    expect(
      await screen.findByText(
        /SELECT \* isn't supported yet: list the columns you need/,
      ),
    ).toBeInTheDocument();
  });

  it("offers the close match for a mistyped table", async () => {
    const { user, gateway } = renderRunner("SELECT t.x FROM tmen t", ["era5"]);
    const row = await screen.findByRole("group", { name: "Table tmen" });
    expect(row).toHaveTextContent(
      "No table tmen in your selected datasets. Did you mean tmean?",
    );
    expect(screen.getByText("To run, choose a table for tmen.")).toBeVisible();
    await user.click(within(row).getByRole("button", { name: "Use tmean" }));
    await user.click(runButton());
    expect(gateway.evaluate).toHaveBeenCalledWith(
      expect.objectContaining({ query: "SELECT t.x FROM {{arg1}} t" }),
      expect.any(AbortSignal),
    );
  });

  it("tells same-named datasets apart by a short ID", async () => {
    TABLES.era5b = [table("era5b-0000-1111", "Era5land", "tmean")];
    try {
      const { user } = renderRunner("SELECT t.x FROM tmean t", [
        "era5",
        "era5b",
      ]);
      const row = await screen.findByRole("group", { name: "Table tmean" });
      expect(row).toHaveTextContent(
        "tmean is in 2 selected datasets: Era5land · era5 and Era5land · era5b-00. Choose one.",
      );
      await user.click(
        within(row).getByRole("button", { name: "Choose a table" }),
      );
      expect(screen.getByText("Era5land · era5b-00")).toBeVisible();
    } finally {
      delete TABLES.era5b;
    }
  });

  it("offers Change to reopen the table choices once every table is bound", async () => {
    const { user } = renderRunner("SELECT t.x FROM tmean t", ["era5"]);
    await user.click(await tablesBound());
    expect(screen.getByRole("group", { name: "Table tmean" })).toBeVisible();
  });

  it("explains once why tables are asked for", async () => {
    renderRunner("SELECT * FROM stations", ["meteo", "hydro"]);
    await screen.findByRole("group", { name: "Table stations" });
    expect(screen.getByRole("region", { name: "Tables" })).toHaveTextContent(
      "Choose the tables to run on. The SQL names tables but not the dataset they come from.",
    );
  });

  it("keeps the form open after the user's own choice, until Done", async () => {
    const { user } = renderRunner("SELECT * FROM stations", ["meteo", "hydro"]);
    const row = await screen.findByRole("group", { name: "Table stations" });
    await user.click(
      within(row).getByRole("button", { name: "Choose a table" }),
    );
    await user.click(screen.getAllByRole("button", { name: "stations" })[0]);

    expect(screen.getByRole("group", { name: "Table stations" })).toBeVisible();
    expect(runButton()).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(await tablesBound()).toBeVisible();
    expect(screen.queryByRole("group", { name: "Table stations" })).toBeNull();
  });

  it("shows the SQL name and the chosen table when they differ", async () => {
    const { user } = renderRunner("SELECT r.x FROM rain r", ["era5"]);
    const row = await screen.findByRole("group", { name: "Table rain" });
    await user.click(
      within(row).getByRole("button", { name: "Choose a table" }),
    );
    await user.click(screen.getByRole("button", { name: "tmean" }));
    await user.click(screen.getByRole("button", { name: "Done" }));

    expect((await tablesBound()).parentElement).toHaveTextContent(
      "rain → tmean · Era5land",
    );
  });

  describe("table choices follow the columns the SQL uses", () => {
    const withColumns = () => {
      TABLES.meteo = [
        { ...STATIONS_METEO, columns: ["id", "name", "elevation"] },
      ];
      TABLES.hydro = [{ ...STATIONS_HYDRO, columns: ["id", "flow"] }];
    };
    const restore = () => {
      TABLES.meteo = [STATIONS_METEO];
      TABLES.hydro = [STATIONS_HYDRO];
    };

    it("lists only the tables with those columns, the rest under Show all tables", async () => {
      withColumns();
      try {
        const { user } = renderRunner("SELECT s.elevation FROM stations s", [
          "meteo",
          "hydro",
        ]);
        const row = await screen.findByRole("group", {
          name: "Table stations",
        });
        await user.click(
          within(row).getByRole("button", {
            name: "Choose a table with these columns",
          }),
        );
        expect(
          screen.getAllByRole("button", { name: "stations" }),
        ).toHaveLength(1);
        expect(screen.queryByText("stations · lacks elevation")).toBeNull();

        await user.click(
          within(row).getByRole("button", { name: "Show all tables" }),
        );
        await user.click(
          within(row).getByRole("button", { name: /Choose a table/ }),
        );
        await user.click(
          screen.getByRole("button", { name: "stations · lacks elevation" }),
        );
        expect(row).toHaveTextContent(
          "This table has no elevation, which the SQL uses. The run will likely fail.",
        );
        expect(runButton()).toBeEnabled();
      } finally {
        restore();
      }
    });

    it("says when no selected dataset has a table with them", async () => {
      withColumns();
      try {
        renderRunner("SELECT r.mm FROM rainfall r", ["meteo"]);
        const row = await screen.findByRole("group", {
          name: "Table rainfall",
        });
        expect(row).toHaveTextContent(
          "No selected dataset has a table with mm. Find datasets",
        );
        expect(
          within(row).getByRole("link", { name: "Find datasets" }),
        ).toBeVisible();
      } finally {
        restore();
      }
    });
  });

  describe("How to edit", () => {
    beforeEach(() => window.localStorage.clear());

    it("starts collapsed when browser storage is unavailable", async () => {
      const getItem = vi
        .spyOn(Storage.prototype, "getItem")
        .mockImplementation(() => {
          throw new Error("blocked");
        });
      try {
        renderRunner("SELECT * FROM tmean", ["era5"]);
        await tablesBound();
        expect(
          screen.getByText("How to edit").closest("details"),
        ).not.toHaveAttribute("open");
      } finally {
        getItem.mockRestore();
      }
    });

    it("starts collapsed, names the shortcuts and has no Insert table button", async () => {
      renderRunner("SELECT * FROM tmean", ["era5"]);
      await tablesBound();
      const help = screen.getByText("How to edit").closest("details");
      expect(help).not.toHaveAttribute("open");
      expect(help).toHaveTextContent("@ picks a table · . picks a column");
      expect(screen.queryByRole("button", { name: /Insert table/ })).toBeNull();
    });

    it("remembers that it was opened", async () => {
      const { user, unmount } = renderRunner("SELECT * FROM tmean", ["era5"]);
      await tablesBound();
      await user.click(screen.getByText("How to edit"));
      expect(window.localStorage.getItem("dg.sqlEditingHelp.open")).toBe("1");
      unmount();

      renderRunner("SELECT * FROM tmean", ["era5"]);
      await tablesBound();
      expect(
        screen.getByText("How to edit").closest("details"),
      ).toHaveAttribute("open");
    });
  });

  it("says why Run is off when every table is bound but the SQL can't run", async () => {
    renderRunner("SELECT t.x FROM tmean t JOIN @", ["era5"]);
    expect(
      await screen.findByText("Finish choosing a table in the SQL."),
    ).toBeVisible();
    expect(runButton()).toBeDisabled();
    expect(await tablesBound()).toBeVisible();
  });

  it("reads a public. prefix as the same table, not a different choice", async () => {
    renderRunner("SELECT t.x FROM public.tmean t", ["era5"]);
    const line = (await tablesBound()).parentElement;
    expect(line).toHaveTextContent(/Reads from\s*tmean\s*·\s*Era5land/);
    expect(line).not.toHaveTextContent("→");
  });

  it("keeps tables with unknown columns among the suggestions", async () => {
    TABLES.meteo = [{ ...STATIONS_METEO, columns: ["id", "name"] }];
    try {
      const { user } = renderRunner("SELECT s.elevation FROM stations s", [
        "meteo",
        "hydro",
      ]);
      const row = await screen.findByRole("group", { name: "Table stations" });
      expect(row).not.toHaveTextContent("No selected dataset has a table");
      await user.click(
        within(row).getByRole("button", {
          name: "Choose a table with these columns",
        }),
      );
      expect(screen.getAllByRole("button", { name: "stations" })).toHaveLength(
        1,
      );
    } finally {
      TABLES.meteo = [STATIONS_METEO];
    }
  });
});
