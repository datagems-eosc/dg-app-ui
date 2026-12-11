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

beforeEach(() => {
  saveOriginalFile.mockReset();
});

describe("SqlQueryRunner", () => {
  it("runs the bound query and shows the preview apart from the answer, with a CSV download", async () => {
    const { gateway, user } = renderRunner("SELECT * FROM tmean", ["era5"]);

    const row = await screen.findByRole("group", { name: "Table tmean" });
    expect(within(row).getByText("Era5land")).toBeInTheDocument();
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
    const result = await screen.findByRole("region", { name: "Query result" });
    expect(result).not.toHaveAttribute("aria-live");
    expect(await within(result).findByText("1991-01-01")).toBeInTheDocument();
    expect(within(result).getByRole("status")).toHaveTextContent(
      "Query ran: 1 row.",
    );
    expect(
      within(result).getByText("Not saved to the conversation"),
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
    await screen.findByRole("group", { name: "Table tmean" });
    await user.click(runButton());
    await screen.findByText("1991-01-01");
    rerender(["era5"], { status: "denied", reason: "not-granted" });
    expect(screen.getByText(/Ask an administrator/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Query result" })).toBeNull();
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
    await screen.findByRole("group", { name: "Table tmean" });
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
    await screen.findByText("1991-01-01");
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
    await screen.findByRole("group", { name: "Table tmean" });
    await user.click(runButton());
    await user.click(
      await screen.findByRole("button", { name: "Download CSV" }),
    );
    expect(
      screen.getByRole("button", { name: "Downloading CSV…" }),
    ).toBeDisabled();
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
      expect(
        within(row).getByText("Found in 2 datasets. Choose one."),
      ).toBeInTheDocument();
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
    expect(
      within(row).getByText(/Add the dataset that contains this table/),
    ).toBeInTheDocument();
    expect(runButton()).toBeDisabled();

    const editor = screen.getByRole("textbox", { name: "SQL" });
    await user.clear(editor);
    const hint =
      "Type @ after FROM or JOIN to pick a table from your selected datasets.";
    expect(editor).toHaveAccessibleDescription(expect.stringContaining(hint));
    expect(screen.getByRole("region", { name: "Tables" })).toHaveTextContent(
      `No table in the SQL yet. ${hint}`,
    );
    expect(runButton()).toBeDisabled();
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
      await screen.findByRole("group", { name: "Table tmean" });
      await user.click(runButton());
      expect(await screen.findByText(title)).toBeInTheDocument();
      const result = screen.getByRole("region", { name: "Query result" });
      expect(within(result).getByRole("status")).toHaveTextContent(
        announcement,
      );
      expect(onRefused).toHaveBeenCalledTimes(rechecks);
    },
  );

  it("gives a generic message and a short reference when the service gave no reason", async () => {
    const { user } = renderRunner(
      "SELECT * FROM tmean",
      ["era5"],
      fakeGateway({
        evaluate: {
          kind: "failed",
          reason: null,
          reference: "b985fe9c-0c2b-40ba-be09-64edafac8454",
        },
      }),
    );
    await screen.findByRole("group", { name: "Table tmean" });
    await user.click(runButton());
    expect(
      await screen.findByText(
        "The service didn't say why. Check the SQL and the limits above, then try again. Reference: b985fe9c",
      ),
    ).toBeInTheDocument();
  });

  it("never binds against the previous selection's tables", async () => {
    let release: () => void = () => {};
    const gateway = fakeGateway();
    const { rerender } = renderRunner("SELECT * FROM tmean", ["era5"], gateway);
    await screen.findByRole("group", { name: "Table tmean" });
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
    expect(
      within(row).getByText(/Not found in the selected datasets/),
    ).toBeInTheDocument();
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
      await screen.findByRole("group", { name: "Table tmean" });
      await user.click(runButton());
      return screen.findByRole("region", { name: "Query result" });
    };

    it.each([
      [0, "No rows returned."],
      [50, "50 rows"],
    ] as const)("shows a complete result for %i rows", async (count, label) => {
      const result = await runWith(previewOf(count, true));
      expect(await within(result).findByText(label)).toBeInTheDocument();
    });

    it.each([true, false])(
      "shows only the first 50 of a larger result (header counted: %s)",
      async (headerCounted) => {
        const result = await runWith(previewOf(5000, headerCounted));
        expect(
          await within(result).findByText("First 50 rows"),
        ).toBeInTheDocument();
        await userEvent.click(
          within(result).getByRole("button", { name: /Show more/ }),
        );
        expect(within(result).getByText("row-50")).toBeInTheDocument();
        expect(within(result).queryByText("row-51")).toBeNull();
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
    await screen.findByRole("group", { name: "Table tmean" });
    await user.click(runButton());
    await screen.findByText("Loading the preview…");

    const editor = screen.getByRole("textbox", { name: "SQL" });
    await user.type(editor, " LIMIT 5");
    finish({
      kind: "read",
      table: { columns: ["day"], rows: [["1991-01-01"]] },
    });
    await screen.findByText("1991-01-01");
    expect(
      screen.getByText("The SQL changed since this run."),
    ).toBeInTheDocument();
  });

  it("blocks Run and explains the limit for WITH", async () => {
    renderRunner(
      "WITH weather AS (SELECT * FROM tmean) SELECT * FROM weather",
      ["era5"],
    );
    await screen.findByRole("group", { name: "Table tmean" });
    expect(
      screen.getByText(/^Run a single SELECT that reads data/),
    ).toBeInTheDocument();
    expect(runButton()).toBeDisabled();
  });
});
