import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MainHeader } from "./MainHeader";

let onboardingEnabled = true;

vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: (id: string) =>
    id === "datasetOnboarding" && onboardingEnabled,
}));

const renderHeader = (isMobile: boolean) =>
  render(
    <MainHeader
      isMobile={isMobile}
      isSidebarOpen={false}
      session={{ user: { name: "Test User", email: "test@example.com" } }}
      onToggleSidebar={vi.fn()}
      onLogout={vi.fn()}
    />,
  );

describe("MainHeader", () => {
  beforeEach(() => {
    onboardingEnabled = true;
  });

  it.each([
    ["phone", true],
    ["desktop", false],
  ])("offers adding a dataset as one named link on %s", (_, isMobile) => {
    renderHeader(isMobile);
    const link = screen.getByRole("link", { name: "Onboard Dataset" });
    expect(link).toHaveAttribute("href", "/datasets/add");
    expect(within(link).queryByRole("button")).toBeNull();
  });

  it("opens the account actions from a named phone button", () => {
    renderHeader(true);
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByText("Logout")).toBeInTheDocument();
  });

  it("keeps the account button when adding datasets is off", () => {
    onboardingEnabled = false;
    renderHeader(true);
    expect(screen.queryByRole("link", { name: "Onboard Dataset" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Account menu" }),
    ).toBeInTheDocument();
  });
});
