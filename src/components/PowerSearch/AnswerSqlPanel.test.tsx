import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PowerSearchGateway } from "@/lib/powerSearch/gateway";
import { AnswerSqlPanel } from "./AnswerSqlPanel";
import { PowerSearchProvider } from "./PowerSearchContext";
import type { PowerSearchAccess } from "./usePowerSearchAccess";

const { useFeatureFlag } = vi.hoisted(() => ({ useFeatureFlag: vi.fn() }));
vi.mock("@/contexts/FeatureFlagsContext", () => ({ useFeatureFlag }));

vi.mock("@/components/ui/SqlEditor", () => import("@ui/SqlEditor.testStub"));

const gateway = {
  readGlobalAccess: vi.fn(),
  readDatasetAccess: vi.fn(),
  readTables: vi.fn(async (_id: string, _signal?: AbortSignal) => ({
    kind: "read" as const,
    tables: [],
  })),
  evaluate: vi.fn(),
  preview: vi.fn(),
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
        principalId: "user",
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

beforeEach(() => {
  useFeatureFlag.mockReturnValue(true);
  window.localStorage.setItem("expertMode", "1");
});

describe("AnswerSqlPanel", () => {
  it("shows the SQL to a power user in Expert mode and opens the runner", async () => {
    renderPanel(GRANTED);
    const toggle = sqlToggle();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.setup().click(toggle as HTMLElement);
    expect(screen.getByRole("textbox", { name: "SQL" })).toHaveValue(
      "SELECT * FROM tmean",
    );
  });

  it("stays hidden without the permission, while checking, or outside a power-search chat", () => {
    renderPanel({ status: "denied", reason: "not-granted" });
    expect(sqlToggle()).toBeNull();
    renderPanel(CHECKING);
    expect(sqlToggle()).toBeNull();
    renderPanel(null);
    expect(sqlToggle()).toBeNull();
  });

  it("hides saved Expert mode when the feature flag is off", () => {
    useFeatureFlag.mockReturnValue(false);
    renderPanel(GRANTED);
    expect(sqlToggle()).toBeNull();
  });

  it("follows the Expert mode switch", () => {
    window.localStorage.setItem("expertMode", "0");
    renderPanel(GRANTED);
    expect(sqlToggle()).toBeNull();
    act(() => {
      window.dispatchEvent(
        new CustomEvent("expert-mode-change", { detail: { enabled: true } }),
      );
    });
    expect(sqlToggle()).not.toBeNull();
  });

  it("keeps the edited SQL while access is checked again, with Run off", async () => {
    const user = userEvent.setup();
    const view = renderPanel(GRANTED);
    await user.click(sqlToggle() as HTMLElement);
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
    await user.click(sqlToggle() as HTMLElement);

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

  it("drops an open draft when the signed-in user changes", async () => {
    const answer = (principalId: string, access: PowerSearchAccess) => (
      <PowerSearchProvider
        value={{ principalId, access, recheck, gateway, datasetIds: ["era5"] }}
      >
        <AnswerSqlPanel sql="SELECT * FROM tmean" />
      </PowerSearchProvider>
    );
    const view = render(answer("first", GRANTED));
    const user = userEvent.setup();
    await user.click(sqlToggle() as HTMLElement);
    const editor = screen.getByRole("textbox", { name: "SQL" });
    await user.type(editor, " LIMIT 3");
    view.rerender(answer("second", CHECKING));
    expect(sqlToggle()).toBeNull();
    view.rerender(answer("second", GRANTED));
    await user.click(sqlToggle() as HTMLElement);
    expect(screen.getByRole("textbox", { name: "SQL" })).toHaveValue(
      "SELECT * FROM tmean",
    );
  });
});
