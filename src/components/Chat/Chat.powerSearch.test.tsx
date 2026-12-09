import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("Chat – Expert mode", () => {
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
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    window.localStorage.setItem("expertMode", "1");
  });

  afterEach(() => {
    window.localStorage.removeItem("expertMode");
  });

  it("restores the saved preference and updates the answer with the input toggle", async () => {
    render(chatWith(chatProps));
    const toggle = await screen.findByRole("button", { name: "Expert mode" });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /SQL query/ })).toBeVisible();
    expect(window.localStorage.getItem("expertMode")).toBe("1");

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: /SQL query/ })).toBeNull();
    expect(window.localStorage.getItem("expertMode")).toBe("0");
  });

  it("keeps the toggle visible while a new selection is checked and hides it on refusal", async () => {
    const view = render(chatWith(chatProps));
    const toggle = await screen.findByRole("button", { name: "Expert mode" });
    let finish!: (value: AccessAnswer) => void;
    gateway.readGlobalAccess.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    gateway.readDatasetAccess.mockResolvedValueOnce("not-granted");
    view.rerender(chatWith({ ...chatProps, selectedDatasets: ["era5"] }));
    expect(toggle).toBeVisible();
    await act(async () => finish("not-granted"));
    expect(screen.queryByRole("button", { name: "Expert mode" })).toBeNull();
  });

  it("drops the open SQL draft when the signed-in user changes", async () => {
    const view = render(chatWith(chatProps));
    const user = userEvent.setup();
    const firstToggle = await screen.findByRole("button", {
      name: /SQL query/,
    });
    await user.click(firstToggle);
    await user.type(screen.getByRole("textbox", { name: "SQL" }), " LIMIT 3");

    api.sessionPrincipalId = "second-user";
    api.powerSearchGateway = { ...gateway };
    view.rerender(chatWith(chatProps));
    const secondToggle = await screen.findByRole("button", {
      name: /SQL query/,
    });
    expect(secondToggle).toHaveAttribute("aria-expanded", "false");
    await user.click(secondToggle);
    expect(screen.getByRole("textbox", { name: "SQL" })).toHaveValue(
      "SELECT * FROM tmean",
    );
  });

  it("keeps the saved preference dormant when Expert mode is disabled", () => {
    expertModeFlag = false;
    render(chatWith(chatProps));
    expect(screen.queryByRole("button", { name: "Expert mode" })).toBeNull();
    expect(screen.queryByRole("button", { name: /SQL query/ })).toBeNull();
    expect(gateway.readGlobalAccess).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("expertMode")).toBe("1");
  });
});
