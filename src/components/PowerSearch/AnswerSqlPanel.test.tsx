import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { PowerSearchGateway } from "@/lib/powerSearch/gateway";
import type { QueryableTable } from "@/lib/powerSearch/tables";
import { AnswerSqlPanel } from "./AnswerSqlPanel";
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
    <AnswerSqlPanel sql="SELECT * FROM tmean" />
  ) : (
    <PowerSearchProvider
      value={{
        access,
        recheck,
        gateway,
        datasetIds: ["era5"],
      }}
    >
      <AnswerSqlPanel sql="SELECT * FROM tmean" />
    </PowerSearchProvider>
  );

const renderPanel = (access: PowerSearchAccess | null) => render(panel(access));

const sqlToggle = () => screen.queryByRole("button", { name: /SQL query/ });

describe("AnswerSqlPanel", () => {
  it("links to a collapsed region, loads on first open, and keeps the query and result on reopen", async () => {
    gateway.readTables.mockClear();
    const user = userEvent.setup();
    renderPanel(GRANTED);
    const toggle = screen.getByRole("button", { name: /SQL query/ });
    const bodyId = toggle.getAttribute("aria-controls") ?? "";
    expect(document.getElementById(bodyId)).toHaveAttribute("hidden");
    expect(gateway.readTables).not.toHaveBeenCalled();

    await user.click(toggle);
    const editor = screen.getByRole("textbox", { name: "SQL" });
    await user.type(editor, " LIMIT 3");
    const table = await screen.findByRole("group", { name: "Table tmean" });
    await user.click(
      within(table).getByRole("button", { name: "Choose a table" }),
    );
    await user.click(screen.getByRole("button", { name: "Tmean archive" }));
    await user.click(screen.getByRole("button", { name: "Run query" }));
    await screen.findByRole("region", { name: "Query result" });

    await user.click(toggle);
    expect(screen.queryByRole("textbox", { name: "SQL" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Query result" })).toBeNull();

    await user.click(toggle);
    expect(screen.getByRole("textbox", { name: "SQL" })).toHaveValue(
      "SELECT * FROM tmean LIMIT 3",
    );
    expect(screen.getByRole("button", { name: "Run query" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Tmean archive" })).toBeVisible();
    expect(
      screen.getByRole("region", { name: "Query result" }),
    ).toHaveTextContent("4.2");
    expect(gateway.readTables).toHaveBeenCalledTimes(1);
  });

  it.each([
    { status: "denied", reason: "not-granted" },
    CHECKING,
    null,
  ] satisfies Array<PowerSearchAccess | null>)(
    "stays hidden before any grant: %j",
    (access) => {
      renderPanel(access);
      expect(sqlToggle()).toBeNull();
    },
  );

  it("keeps the edited SQL while access is checked again, with Run off", async () => {
    const user = userEvent.setup();
    const view = renderPanel(GRANTED);
    await user.click(screen.getByRole("button", { name: /SQL query/ }));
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
    await user.click(screen.getByRole("button", { name: /SQL query/ }));

    view.rerender(panel({ status: "denied", reason: "not-granted" }));
    expect(screen.queryByRole("textbox", { name: "SQL" })).toBeNull();
    expect(
      screen.getByText("No power-search access to these datasets"),
    ).toBeInTheDocument();

    view.rerender(panel({ status: "denied", reason: "unreadable" }));
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(recheck).toHaveBeenCalled();

    view.rerender(panel({ status: "denied", reason: "no-datasets" }));
    expect(
      screen.getByText("Select the datasets this query reads"),
    ).toBeInTheDocument();

    view.rerender(panel(GRANTED));
    expect(screen.getByRole("textbox", { name: "SQL" })).toBeInTheDocument();
  });
});
