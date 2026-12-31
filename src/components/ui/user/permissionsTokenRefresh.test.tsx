import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ErrorProvider } from "@/contexts/ErrorContext";
import { publishSession } from "@/lib/auth/sharedRefresh";
import { DatasetPermissionsModal } from "./DatasetPermissionsModal";
import RolesPermissionsSection from "./RolesPermissionsSection";

const { useSession, getSession } = vi.hoisted(() => ({
  useSession: vi.fn(),
  getSession: vi.fn(),
}));
vi.mock("next-auth/react", () => ({ useSession, getSession }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: (id: string) => id === "datasetMetadataEdit",
}));

const setToken = (accessToken: string) => {
  useSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken, user: { id: "user" } },
  });
};

beforeEach(() => {
  publishSession(null);
  getSession.mockReset();
  setToken("first");
  window.__env = {
    ...window.__env,
    DATAGEMS_API_BASE_URL: "https://gateway.test",
  };
});

afterEach(() => vi.unstubAllGlobals());

it("keeps the Roles & Permissions view and its filter through a token refresh", async () => {
  const fetch = vi.fn(async (url: string) =>
    Response.json(url.includes("context-grants") ? [] : { items: [] }),
  );
  vi.stubGlobal("fetch", fetch);
  const view = (
    <ErrorProvider>
      <RolesPermissionsSection />
    </ErrorProvider>
  );
  const { rerender, container } = render(view);
  expect(await screen.findByText(/no results found/i)).toBeVisible();
  const search = screen.getByPlaceholderText("Search...");
  fireEvent.change(search, { target: { value: "weather" } });
  const reads = fetch.mock.calls.length;
  expect(reads).toBeGreaterThan(0);

  setToken("next");
  await act(async () =>
    rerender(
      <ErrorProvider>
        <RolesPermissionsSection />
      </ErrorProvider>,
    ),
  );

  expect(search).toHaveValue("weather");
  expect(screen.getByText(/no results found/i)).toBeVisible();
  expect(container.querySelector(".animate-pulse")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(reads);
});

it("does not retry the dataset edit-permission lookup with another account", async () => {
  getSession.mockResolvedValue({
    accessToken: "other-token",
    user: { id: "another-user" },
  });
  const query = vi.fn(async (init?: RequestInit) =>
    new Headers(init?.headers).get("authorization") === "Bearer first"
      ? new Response(null, { status: 401 })
      : Response.json({
          items: [{ id: "ds-1", name: "ds-1", permissions: ["editdataset"] }],
        }),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/context-grants")) {
        return Response.json([
          { targetType: 0, targetId: "ds-1", principalType: 0, role: "browse" },
        ]);
      }
      if (url.endsWith("/dataset/query")) return query(init);
      return Response.json({ items: [], permissions: [] });
    }),
  );
  render(
    <ErrorProvider>
      <RolesPermissionsSection />
    </ErrorProvider>,
  );

  await screen.findByRole("button", { name: "ds-1" });
  expect(query).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Edit dataset" })).toBeNull();
});

it("aborts a pending dataset permission lookup when the settings account changes", async () => {
  let firstSignal: AbortSignal | undefined;
  let finishFirstQuery!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/context-grants")) {
        return Response.json([
          { targetType: 0, targetId: "ds-1", principalType: 0, role: "browse" },
        ]);
      }
      if (url.endsWith("/dataset/query")) {
        if (
          new Headers(init?.headers).get("authorization") === "Bearer first"
        ) {
          firstSignal = init?.signal ?? undefined;
          return new Promise<Response>((resolve) => {
            finishFirstQuery = resolve;
          });
        }
        return Response.json({
          items: [{ id: "ds-1", name: "Current dataset" }],
        });
      }
      return Response.json({ items: [], permissions: [] });
    }),
  );
  const view = () => (
    <ErrorProvider>
      <RolesPermissionsSection />
    </ErrorProvider>
  );
  const { rerender } = render(view());
  await waitFor(() => expect(firstSignal).toBeDefined());

  useSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "other-token", user: { id: "another-user" } },
  });
  rerender(view());
  expect(firstSignal?.aborted).toBe(true);
  await screen.findByRole("button", { name: "Current dataset" });

  await act(async () =>
    finishFirstQuery(
      Response.json({
        items: [
          { id: "ds-1", name: "Old dataset", permissions: ["editdataset"] },
        ],
      }),
    ),
  );
  expect(screen.queryByText("Old dataset")).toBeNull();
  expect(screen.queryByRole("button", { name: "Edit dataset" })).toBeNull();
});

it("keeps an open permission dialog and its group selection through a token refresh", async () => {
  const fetch = vi.fn(async (url: string) =>
    Response.json(
      url.includes("/user/group/query")
        ? { items: [{ id: "research", name: "Research group" }] }
        : { "ds-1": ["dg_ds-browse", "dg_ds-download"] },
    ),
  );
  vi.stubGlobal("fetch", fetch);
  const dialog = () => (
    <ErrorProvider>
      <DatasetPermissionsModal
        isOpen
        datasetId="ds-1"
        datasetName="Weather"
        onClose={() => {}}
      />
    </ErrorProvider>
  );
  const { rerender } = render(dialog());
  const browse = await screen.findByLabelText("Research group Browse");
  const reads = fetch.mock.calls.length;
  expect(browse).toHaveAttribute("aria-pressed", "true");

  setToken("next");
  await act(async () => rerender(dialog()));

  expect(screen.getByLabelText("Research group Browse")).toBe(browse);
  expect(browse).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByText(/loading groups/i)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(reads);
});
