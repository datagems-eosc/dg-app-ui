import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AccessAnswer,
  PowerSearchGateway,
} from "@/lib/powerSearch/gateway";
import Chat from "./Chat";

let expertModeFlag = true;
const router = { push: vi.fn(), replace: vi.fn() };
const gateway = {
  readGlobalAccess: vi.fn(async (): Promise<AccessAnswer> => "granted"),
  readDatasetAccess: vi.fn(),
  readTables: vi.fn(async () => ({ kind: "read" as const, tables: [] })),
  evaluate: vi.fn(),
  preview: vi.fn(),
  download: vi.fn(),
} satisfies PowerSearchGateway;

const api = {
  hasToken: true,
  queryDatasets: async () => ({ items: [] }),
  sessionPrincipalId: "user",
  powerSearchGateway: gateway,
};
const collections = {
  apiCollections: [],
  collections: [],
  extraCollections: [],
  isLoading: false,
};

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/chat",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: (name: string) => name === "expertMode" && expertModeFlag,
}));
vi.mock("@/hooks/useApi", () => ({ useApi: () => api }));
vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => collections,
}));
vi.mock("@/lib/scrollUtils", () => ({
  scrollToBottom: vi.fn(),
}));
vi.mock("@/components/ui/SqlEditor", () => import("@ui/SqlEditor.testStub"));

const chatWith = (props: Partial<React.ComponentProps<typeof Chat>>) => (
  <Chat selectedDatasets={[]} onSelectedDatasetsChange={vi.fn()} {...props} />
);

describe("Chat – SQL view and editing", () => {
  const answerEntry = {
    result: { table: { columns: [], rows: [] } },
    process: { sql: { query: "SELECT * FROM tmean" } },
  };
  const chatProps = {
    conversationId: "conv-1",
    initialMessages: [
      {
        id: "answer",
        kind: 3,
        createdAt: "2026-11-20T10:00:00Z",
        data: { kind: 3, version: "1", payload: { entries: [answerEntry] } },
      },
    ],
  } satisfies Partial<React.ComponentProps<typeof Chat>>;

  beforeEach(() => {
    vi.clearAllMocks();
    expertModeFlag = true;
    api.sessionPrincipalId = "user";
    api.powerSearchGateway = gateway;
    gateway.readGlobalAccess.mockResolvedValue("granted");
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  it("has no Expert Mode toggle in the input", async () => {
    render(chatWith(chatProps));
    await screen.findByRole("button", { name: "Edit query" });
    expect(screen.queryByRole("button", { name: /Expert mode/i })).toBeNull();
  });

  it("shows the answer's SQL read-only to a user without the grant", async () => {
    gateway.readGlobalAccess.mockResolvedValue("not-granted");
    render(chatWith(chatProps));
    expect(await screen.findByText(/needs power-search access/)).toBeVisible();
    expect(screen.getByText("SELECT * FROM tmean")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Edit query" })).toBeNull();
  });

  it("offers Edit query with the grant and hides it once the selection is refused", async () => {
    const view = render(chatWith(chatProps));
    expect(
      await screen.findByRole("button", { name: "Edit query" }),
    ).toBeVisible();
    gateway.readGlobalAccess.mockResolvedValue("not-granted");
    gateway.readDatasetAccess.mockResolvedValue("not-granted");
    view.rerender(chatWith({ ...chatProps, selectedDatasets: ["era5"] }));
    expect(await screen.findByText(/needs power-search access/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Edit query" })).toBeNull();
  });

  it("drops the open SQL draft when the signed-in user changes", async () => {
    const view = render(chatWith(chatProps));
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit query" }));
    await user.type(screen.getByRole("textbox", { name: "SQL" }), " LIMIT 3");

    api.sessionPrincipalId = "second-user";
    api.powerSearchGateway = { ...gateway };
    view.rerender(chatWith(chatProps));
    await user.click(await screen.findByRole("button", { name: "Edit query" }));
    // The fresh editor starts from the tidied answer SQL, without the draft.
    expect(screen.getByRole("textbox", { name: "SQL" })).toHaveValue(
      "SELECT *\nFROM tmean",
    );
  });

  it("shows the SQL without editing when Expert mode is switched off", async () => {
    expertModeFlag = false;
    render(chatWith(chatProps));
    expect(await screen.findByText("SELECT * FROM tmean")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Edit query" })).toBeNull();
    expect(gateway.readGlobalAccess).not.toHaveBeenCalled();
  });
});
