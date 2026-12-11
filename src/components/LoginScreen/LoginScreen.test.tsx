import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const signOut = vi.hoisted(() => vi.fn());
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: { user: { name: "Test User" } },
    status: "authenticated",
  }),
  signIn: vi.fn(),
  signOut,
}));

import { SESSION_RECORD_KEY } from "@/lib/datasetOnboarding/recovery";
import LoginScreen from "./LoginScreen";

describe("LoginScreen sign-out", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("removes the stored Language run before signing out", () => {
    sessionStorage.setItem("language_analysis", "{}");
    let storedAtSignOut: string | null = "not called";
    signOut.mockImplementation(() => {
      storedAtSignOut = sessionStorage.getItem("language_analysis");
    });
    render(<LoginScreen />);

    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(storedAtSignOut).toBeNull();
  });

  it("removes the dataset onboarding record before signing out", () => {
    sessionStorage.setItem(SESSION_RECORD_KEY, "{}");
    let storedAtSignOut: string | null = "not called";
    signOut.mockImplementation(() => {
      storedAtSignOut = sessionStorage.getItem(SESSION_RECORD_KEY);
    });
    render(<LoginScreen />);

    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));

    expect(storedAtSignOut).toBeNull();
  });

  it("still signs out when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    render(<LoginScreen />);

    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));

    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
