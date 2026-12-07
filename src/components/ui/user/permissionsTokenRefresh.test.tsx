import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ErrorProvider } from "@/contexts/ErrorContext";
import { DatasetPermissionsModal } from "./DatasetPermissionsModal";
import RolesPermissionsSection from "./RolesPermissionsSection";

const useSession = vi.hoisted(() => vi.fn());
vi.mock("next-auth/react", () => ({ useSession, getSession: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: () => false,
}));

const setToken = (accessToken: string) => {
  useSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken, user: { id: "user" } },
  });
};

beforeEach(() => {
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
