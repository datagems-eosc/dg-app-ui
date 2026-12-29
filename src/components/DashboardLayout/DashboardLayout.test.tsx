import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tabbableWithin } from "@/hooks/useModalFocus";
import { SESSION_RECORD_KEY } from "@/lib/datasetOnboarding/recovery";
import { clearVocabularyCache, loadLicenses } from "@/lib/vocabularyService";
import DashboardLayout from "./DashboardLayout";

let session: { user: { name: string } } | null = { user: { name: "Test" } };

const collections = {
  refreshAllCollections: vi.fn(),
};

vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => collections,
}));
vi.mock("@/hooks/useApi", () => ({ useApi: () => ({ hasToken: true }) }));
const signOut = vi.hoisted(() => vi.fn());
vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: session }),
  signOut,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/browse",
}));
vi.mock("@ui/SidebarContent", () => ({ SidebarContent: () => null }));
vi.mock("@ui/SidebarHeader", () => ({
  SidebarHeader: () => <button type="button">New chat</button>,
}));
vi.mock("@ui/MainHeader", () => ({
  MainHeader: ({
    isSidebarOpen,
    onToggleSidebar,
    onLogout,
  }: {
    isSidebarOpen: boolean;
    onToggleSidebar: () => void;
    onLogout: () => void;
  }) => (
    <>
      <button
        type="button"
        aria-label="Navigation"
        aria-expanded={isSidebarOpen}
        onClick={onToggleSidebar}
      />
      <button type="button" tabIndex={-1} onClick={onLogout}>
        Sign out
      </button>
    </>
  ),
}));
vi.mock("../CollectionSettingsModal", () => ({ default: () => null }));

describe("DashboardLayout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    session = { user: { name: "Test" } };
  });

  describe("sign-out", () => {
    afterEach(() => {
      vi.restoreAllMocks();
      sessionStorage.clear();
      clearVocabularyCache();
    });

    it("shares licences until sign-out and fetches fresh ones afterwards", async () => {
      const request = vi
        .fn()
        .mockResolvedValueOnce(["MIT"])
        .mockResolvedValueOnce(["CC0"]);
      await loadLicenses(request);
      expect(await loadLicenses(request)).toMatchObject([{ value: "MIT" }]);
      expect(request).toHaveBeenCalledTimes(1);

      render(<DashboardLayout>page</DashboardLayout>);
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

      expect(await loadLicenses(request)).toMatchObject([{ value: "CC0" }]);
      expect(request).toHaveBeenCalledTimes(2);
    });

    it("removes the stored Language run before the session ends", () => {
      sessionStorage.setItem("language_analysis", "{}");
      let storedAtSignOut: string | null = "not called";
      signOut.mockImplementation(() => {
        storedAtSignOut = sessionStorage.getItem("language_analysis");
      });
      render(<DashboardLayout>page</DashboardLayout>);

      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

      expect(signOut).toHaveBeenCalledWith({ callbackUrl: "/" });
      expect(storedAtSignOut).toBeNull();
    });

    it("removes the dataset onboarding record before the session ends", () => {
      sessionStorage.setItem(SESSION_RECORD_KEY, "{}");
      let storedAtSignOut: string | null = "not called";
      signOut.mockImplementation(() => {
        storedAtSignOut = sessionStorage.getItem(SESSION_RECORD_KEY);
      });
      render(<DashboardLayout>page</DashboardLayout>);

      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

      expect(storedAtSignOut).toBeNull();
    });

    it("still signs out when storage is blocked", () => {
      vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
        throw new Error("SecurityError");
      });
      render(<DashboardLayout>page</DashboardLayout>);

      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

      expect(signOut).toHaveBeenCalledTimes(1);
    });
  });

  it("leaves loading the collection lists to the provider", () => {
    const { rerender } = render(<DashboardLayout>page</DashboardLayout>);
    rerender(<DashboardLayout>page</DashboardLayout>);

    expect(screen.getByText("page")).toBeInTheDocument();
    expect(collections.refreshAllCollections).not.toHaveBeenCalled();
  });

  it("refreshes the collection list when asked to", () => {
    render(<DashboardLayout>page</DashboardLayout>);

    window.dispatchEvent(new Event("forceCollectionsRefresh"));

    expect(collections.refreshAllCollections).toHaveBeenCalledTimes(1);
  });

  it("asks for nothing while signed out", () => {
    session = null;

    render(<DashboardLayout>page</DashboardLayout>);

    expect(collections.refreshAllCollections).not.toHaveBeenCalled();
  });

  describe("app navigation", () => {
    const initialWidth = window.innerWidth;

    const setWidth = (width: number) => {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        writable: true,
        value: width,
      });
    };

    const resizeTo = (width: number) => {
      act(() => {
        setWidth(width);
        window.dispatchEvent(new Event("resize"));
      });
    };

    const navigation = () => screen.getByRole("button", { name: "Navigation" });

    afterEach(() => {
      setWidth(initialWidth);
      sessionStorage.clear();
    });

    it.each([
      [1440, true],
      [1280, true],
      [1279, false],
      [1024, false],
      [768, false],
      [390, false],
    ])("at %i px starts open: %s", (width, open) => {
      setWidth(width);

      render(<DashboardLayout>page</DashboardLayout>);

      expect(navigation()).toHaveAttribute("aria-expanded", String(open));
    });

    it("places the fixed skip link in the header only with wide, open navigation", () => {
      setWidth(1024);
      render(<DashboardLayout>page</DashboardLayout>);
      const link = screen.getByRole("link", { name: "Skip to main content" });
      expect(link).toHaveClass(
        "focus-visible:fixed",
        "focus-visible:top-20",
        "focus-visible:left-1/2",
      );

      for (const width of [1024, 1279, 900]) {
        resizeTo(width);
        expect(link).toHaveClass(
          "focus-visible:top-20",
          "focus-visible:left-1/2",
        );

        fireEvent.click(navigation());
        expect(link).toHaveClass(
          "focus-visible:top-20",
          "md:focus-visible:left-[calc(var(--sidebar-offset)+1.5rem)]",
        );
        fireEvent.click(navigation());
      }

      resizeTo(1280);
      expect(link).toHaveClass(
        "xl:focus-visible:top-4",
        "md:focus-visible:left-[calc(var(--sidebar-offset)+1.5rem)]",
      );

      fireEvent.click(navigation());
      expect(link).toHaveClass(
        "focus-visible:top-20",
        "focus-visible:left-1/2",
      );
      expect(link).not.toHaveClass("xl:focus-visible:top-4");

      resizeTo(390);
      fireEvent.click(navigation());
      expect(link).toHaveClass(
        "focus-visible:top-20",
        "focus-visible:left-1/2",
      );
      expect(link).not.toHaveClass("xl:focus-visible:top-4");
    });

    it("offers the skip link as the first Tab stop before the open navigation", async () => {
      setWidth(1440);
      const user = userEvent.setup();
      render(<DashboardLayout>page</DashboardLayout>);

      await user.tab();
      expect(
        screen.getByRole("link", { name: "Skip to main content" }),
      ).toHaveFocus();
      await user.tab();
      expect(screen.getByRole("button", { name: "New chat" })).toHaveFocus();
    });

    it("moves focus into main content when the skip link is activated", async () => {
      setWidth(1440);
      const user = userEvent.setup();
      render(
        <DashboardLayout>
          <button type="button">Page action</button>
        </DashboardLayout>,
      );
      const main = screen.getByRole("main");
      const skipLink = screen.getByRole<HTMLAnchorElement>("link", {
        name: "Skip to main content",
      });
      expect(document.getElementById(skipLink.hash.slice(1))).toBe(main);

      await user.tab();
      await user.keyboard("{Enter}");
      expect(main).toHaveFocus();
      expect(navigation()).toHaveAttribute("aria-expanded", "true");
      await user.tab();
      expect(screen.getByRole("button", { name: "Page action" })).toHaveFocus();
    });

    it("closes the full-screen phone navigation when skipping to main content", async () => {
      setWidth(390);
      const user = userEvent.setup();
      render(<DashboardLayout>page</DashboardLayout>);

      fireEvent.click(navigation());
      expect(navigation()).toHaveAttribute("aria-expanded", "true");
      await user.tab();
      await user.keyboard("{Enter}");

      expect(screen.getByRole("main")).toHaveFocus();
      expect(navigation()).toHaveAttribute("aria-expanded", "false");
    });

    it("keeps the covered header and page out of phone navigation", () => {
      setWidth(390);
      const { container } = render(
        <DashboardLayout>
          <button type="button">Page action</button>
        </DashboardLayout>,
      );
      fireEvent.click(navigation());
      expect(tabbableWithin(container).map((item) => item.textContent)).toEqual(
        ["Skip to main content", "New chat"],
      );
    });

    it("keeps a collapsed navigation out of the tab order", () => {
      setWidth(1024);
      const { container } = render(<DashboardLayout>page</DashboardLayout>);
      // jsdom does not apply `inert`; the app's own tab-order helper does.
      const tabOrder = () =>
        tabbableWithin(container).map(
          (element) =>
            element.getAttribute("aria-label") ?? element.textContent,
        );

      expect(tabOrder()).toEqual(["Skip to main content", "Navigation"]);

      fireEvent.click(navigation());
      expect(tabOrder()).toEqual([
        "Skip to main content",
        "New chat",
        "Navigation",
      ]);

      fireEvent.click(navigation());
      expect(tabOrder()).toEqual(["Skip to main content", "Navigation"]);
    });

    it("keeps a collapsed desktop sidebar when navigating to another page", () => {
      setWidth(1440);
      const first = render(<DashboardLayout>Collections</DashboardLayout>);
      fireEvent.click(navigation());
      first.unmount();

      render(<DashboardLayout>Collection details</DashboardLayout>);
      expect(navigation()).toHaveAttribute("aria-expanded", "false");
    });

    it("keeps the user's choice while the width stays in the same range", () => {
      setWidth(768);
      render(<DashboardLayout>page</DashboardLayout>);

      fireEvent.click(navigation());
      resizeTo(800);

      expect(navigation()).toHaveAttribute("aria-expanded", "true");

      resizeTo(1440);
      fireEvent.click(navigation());
      resizeTo(1500);

      expect(navigation()).toHaveAttribute("aria-expanded", "false");
    });

    it("keeps the navigation open on a phone while the keyboard resizes the window", () => {
      setWidth(390);
      render(<DashboardLayout>page</DashboardLayout>);

      fireEvent.click(navigation());
      resizeTo(389);

      expect(navigation()).toHaveAttribute("aria-expanded", "true");
    });

    it("returns to the default for the new width when the width crosses a breakpoint", () => {
      setWidth(1440);
      render(<DashboardLayout>page</DashboardLayout>);

      resizeTo(1024);
      expect(navigation()).toHaveAttribute("aria-expanded", "false");

      fireEvent.click(navigation());
      resizeTo(390);
      expect(navigation()).toHaveAttribute("aria-expanded", "false");

      resizeTo(1440);
      expect(navigation()).toHaveAttribute("aria-expanded", "true");
    });
  });

  it("lets the page column shrink so wide page content cannot widen the window", () => {
    render(
      <DashboardLayout>
        <div data-testid="page" />
      </DashboardLayout>,
    );

    const main = screen.getByRole("main");
    const column = main.parentElement as HTMLElement;

    expect(main).toContainElement(screen.getByTestId("page"));
    // The column is the flex item next to the fixed navigation. A flex item
    // defaults to `min-width: auto`, which lets a wide table or PDF stretch it
    // and the whole page past the viewport (UI 374).
    expect(column.parentElement).toHaveClass("flex");
    expect(column).toHaveClass("flex-1", "min-w-0");
    expect(main).toHaveClass("overflow-x-clip");
  });
});
