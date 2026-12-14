import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AnswerDataPanel } from "@ui/chat/answer/AnswerDataPanel";
import { describe, expect, it, vi } from "vitest";
import type { PowerSearchGateway } from "@/lib/powerSearch/gateway";
import type { QueryableTable } from "@/lib/powerSearch/tables";
import { AnswerSqlView } from "./AnswerSqlView";
import { PowerSearchProvider } from "./PowerSearchContext";
import type { PowerSearchAccess } from "./usePowerSearchAccess";

vi.mock("@/components/ui/SqlEditor", () => import("@ui/SqlEditor.testStub"));

const tables = ["Tmean data", "Tmean archive"].map(
  (name): QueryableTable => ({
    key: name,
    datasetId: "era5",
    datasetName: "Era5land",
    fileObjectId: name,
    kind: "csv",
    name,
    sqlNames: ["tmean"],
    columns: null,
  }),
);

const gateway = {
  readGlobalAccess: vi.fn(),
  readDatasetAccess: vi.fn(),
  readTables: vi.fn(async (_id: string, _signal?: AbortSignal) => ({
    kind: "read" as const,
    tables,
  })),
  evaluate: vi.fn(async () => ({ kind: "ran" as const, id: "run-1" })),
  preview: vi.fn(async () => ({
    kind: "read" as const,
    table: { columns: ["temperature"], rows: [["4.2"]] },
  })),
  download: vi.fn(),
} satisfies PowerSearchGateway;

const GRANTED: PowerSearchAccess = { status: "granted", scope: "datasets" };
const CHECKING: PowerSearchAccess = { status: "checking" };
const recheck = vi.fn();

const panel = (access: PowerSearchAccess | null) =>
  access === null ? (
    <AnswerSqlView sql="SELECT * FROM tmean" />
  ) : (
    <PowerSearchProvider
      value={{
        access,
        recheck,
        gateway,
        datasetIds: ["era5"],
      }}
    >
      <AnswerSqlView sql="SELECT * FROM tmean" />
    </PowerSearchProvider>
  );

const renderPanel = (access: PowerSearchAccess | null) => render(panel(access));

const editButton = () => screen.queryByRole("button", { name: "Edit query" });
const HINT =
  "Editing and running SQL needs power-search access on the datasets it reads.";

describe("AnswerSqlView", () => {
  it("shows the SQL read only, with Copy", async () => {
    const user = userEvent.setup();
    // After setup: user-event installs its own clipboard.
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    renderPanel(null);
    expect(
      screen.getByRole("textbox", { name: "SQL behind this answer" }),
    ).toHaveValue("SELECT *\nFROM tmean");
    await user.click(screen.getByRole("button", { name: "Copy SQL" }));
    expect(writeText).toHaveBeenCalledWith("SELECT *\nFROM tmean");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeVisible();
  });

  it.each([
    { access: { status: "denied", reason: "not-granted" }, hint: true },
    { access: CHECKING, hint: false },
    // Editing switched off for everyone: no access to explain.
    { access: null, hint: false },
  ] satisfies Array<{ access: PowerSearchAccess | null; hint: boolean }>)(
    "offers no editing without a grant: %j",
    ({ access, hint }) => {
      renderPanel(access);
      expect(editButton()).toBeNull();
      expect(screen.queryByText(HINT) !== null).toBe(hint);
    },
  );

  it("says a table's dataset didn't load instead of calling it missing", async () => {
    gateway.readTables.mockResolvedValueOnce({ kind: "failed" } as never);
    renderPanel(GRANTED);
    expect(await screen.findByText(/tables didn’t load/)).toBeVisible();
    expect(screen.queryByText(/not in your selected datasets/)).toBeNull();
  });

  it("opens the editor with Edit query, runs, and shows the result in the answer panel", async () => {
    gateway.readTables.mockClear();
    const user = userEvent.setup();
    renderPanel(GRANTED);
    expect(gateway.readTables).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Edit query" }));
    const editor = screen.getByRole("textbox", { name: "SQL" });
    await user.type(editor, " LIMIT 3");
    const table = await screen.findByRole("group", { name: "Table tmean" });
    await user.click(
      within(table).getByRole("button", { name: "Choose a table" }),
    );
    await user.click(screen.getByRole("button", { name: /Tmean archive/ }));
    await user.click(screen.getByRole("button", { name: "Run query" }));
    const result = await screen.findByRole("region", { name: "Run result" });
    // One row with one value: the panel shows it as a value.
    expect(within(result).getByRole("tab", { name: "Value" })).toBeVisible();
    expect(within(result).queryByRole("tab", { name: "SQL" })).toBeNull();
    expect(result).toHaveTextContent("4.2");
    expect(
      within(result).getByRole("button", { name: "Download CSV" }),
    ).toBeVisible();
  });

  it("on a phone, closes the editor sheet and reopens it with the draft kept", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const user = userEvent.setup();
    renderPanel(GRANTED);
    await user.click(screen.getByRole("button", { name: "Edit query" }));
    expect(screen.getByRole("heading", { name: "Edit query" })).toHaveFocus();
    await user.type(screen.getByRole("textbox", { name: "SQL" }), " LIMIT 3");
    await user.click(screen.getByRole("button", { name: "Close editor" }));
    expect(
      screen.getByRole("button", { name: "Continue editing" }),
    ).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Continue editing" }));
    expect(screen.getByRole("textbox", { name: "SQL" })).toHaveValue(
      "SELECT *\nFROM tmean LIMIT 3",
    );
    expect(
      screen.queryByRole("button", { name: "Continue editing" }),
    ).toBeNull();
    expect(
      screen.getByRole("dialog", { name: "Edit query" }),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("keeps the edited SQL while access is checked again, with Run off", async () => {
    const user = userEvent.setup();
    const view = renderPanel(GRANTED);
    await user.click(screen.getByRole("button", { name: "Edit query" }));
    const editor = screen.getByRole("textbox", { name: "SQL" });
    await user.clear(editor);
    await user.type(editor, "SELECT 1 FROM tmin");

    view.rerender(panel(CHECKING));
    expect(screen.getByRole("textbox", { name: "SQL" })).toHaveValue(
      "SELECT 1 FROM tmin",
    );
    expect(screen.getByRole("button", { name: "Run query" })).toBeDisabled();
    expect(screen.getByText("Checking your access…")).toBeInTheDocument();
  });

  it("explains a lost grant in place, and offers a retry when access could not be read", async () => {
    const user = userEvent.setup();
    const view = renderPanel(GRANTED);
    await user.click(screen.getByRole("button", { name: "Edit query" }));

    view.rerender(panel({ status: "denied", reason: "not-granted" }));
    expect(screen.queryByRole("textbox", { name: "SQL" })).toBeNull();
    expect(
      screen.getByText("No power-search access to these datasets"),
    ).toBeInTheDocument();

    view.rerender(panel({ status: "denied", reason: "unreadable" }));
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(recheck).toHaveBeenCalled();

    view.rerender(panel(GRANTED));
    expect(screen.getByRole("textbox", { name: "SQL" })).toBeInTheDocument();
  });

  it("shows the service's one-line SQL tidied", () => {
    render(
      <AnswerSqlView sql="SELECT a, b FROM tmean WHERE a = 1 AND b = 2" />,
    );
    expect(
      screen.getByRole("textbox", { name: "SQL behind this answer" }),
    ).toHaveValue("SELECT a,\n  b\nFROM tmean\nWHERE a = 1\n  AND b = 2");
  });

  it("puts Edit query and Copy in the answer panel's top row", () => {
    render(
      <PowerSearchProvider
        value={{ access: GRANTED, recheck, gateway, datasetIds: ["era5"] }}
      >
        <AnswerDataPanel
          data={null}
          sqlView={<AnswerSqlView sql="SELECT * FROM tmean" />}
          onDownloadCsv={vi.fn()}
          onDownloadChart={vi.fn()}
        />
      </PowerSearchProvider>,
    );
    const topRow = screen.getByRole("tablist").parentElement as HTMLElement;
    expect(topRow).toHaveTextContent("SQL behind this answer");
    expect(
      within(topRow).getByRole("button", { name: "Edit query" }),
    ).toBeVisible();
    expect(
      within(topRow).getByRole("button", { name: "Copy SQL" }),
    ).toBeVisible();
  });
});
