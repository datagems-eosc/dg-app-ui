import { render, screen } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const signIn = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({
  current: { status: "loading", data: null } as {
    status: string;
    data: unknown;
  },
}));

vi.mock("next-auth/react", () => ({
  signIn,
  useSession: () => session.current,
}));
vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/FeatureFlagGuard", () => ({
  FeatureFlagGuard: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock("./LanguageTabBar", () => ({ default: () => null }));

import { LANGUAGE_RUN_KEY } from "@/lib/languageAnalysis/runStore";
import LanguageWorkspaceLayout from "./layout";

const renderLayout = () =>
  render(
    <LanguageWorkspaceLayout>
      <button type="button">Start Analysis</button>
    </LanguageWorkspaceLayout>,
  );

describe("LanguageWorkspaceLayout access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it("sends a signed-out visitor to sign in and shows no Language page", () => {
    session.current = { status: "unauthenticated", data: null };

    renderLayout();

    expect(signIn).toHaveBeenCalledWith("keycloak");
    expect(screen.queryByText("Start Analysis")).not.toBeInTheDocument();
  });

  it("removes the stored analysis when the session ends without a sign-out", () => {
    sessionStorage.setItem(LANGUAGE_RUN_KEY, "{}");
    session.current = { status: "unauthenticated", data: null };

    renderLayout();

    expect(sessionStorage.getItem(LANGUAGE_RUN_KEY)).toBeNull();
  });

  it("offers no Start Analysis while the session is still loading", () => {
    session.current = { status: "loading", data: null };

    renderLayout();

    expect(screen.queryByText("Start Analysis")).not.toBeInTheDocument();
    expect(signIn).not.toHaveBeenCalled();
  });

  it("shows the Language page once the session is signed in", () => {
    session.current = {
      status: "authenticated",
      data: { user: { email: "user@example.org" }, accessToken: "t" },
    };

    renderLayout();

    expect(screen.getByText("Start Analysis")).toBeInTheDocument();
    expect(signIn).not.toHaveBeenCalled();
  });
});
