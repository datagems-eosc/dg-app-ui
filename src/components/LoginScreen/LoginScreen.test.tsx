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

import {
  readConversationSelection,
  storeConversationSelection,
} from "@/lib/chatSelection/conversationSelection";
import {
  chatUrlForDatasets,
  readChatSelection,
} from "@/lib/chatSelection/handover";
import { SESSION_RECORD_KEY } from "@/lib/datasetOnboarding/recovery";
import LoginScreen from "./LoginScreen";

const CONV = "c0ffee00-0000-4000-8000-0000000000d1";
const A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";
const longList = Array.from(
  { length: 60 },
  (_, i) => `00000000-0000-4000-8000-${i.toString(16).padStart(12, "0")}`,
);

describe("LoginScreen version", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("shows the built version on the sign-in card", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_VERSION", "2.3.4");
    render(<LoginScreen />);

    expect(screen.getByText("v2.3.4")).toBeInTheDocument();
  });

  it.each([undefined, ""])("omits a missing version (%s)", (version) => {
    vi.stubEnv("NEXT_PUBLIC_APP_VERSION", version);
    render(<LoginScreen />);

    expect(screen.queryByText(/^v(?:\d|$)/)).not.toBeInTheDocument();
  });
});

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

  it("removes every chat selection this tab keeps before signing out", () => {
    storeConversationSelection(CONV, "user-1", [A]);
    const url = chatUrlForDatasets(longList, "user-1");
    render(<LoginScreen />);

    fireEvent.click(screen.getByRole("button", { name: /sign out/i }));

    expect(readConversationSelection(CONV, "user-1")).toBeNull();
    expect(
      readChatSelection(new URLSearchParams(url.split("?")[1]), "user-1"),
    ).toEqual([]);
    expect(signOut).toHaveBeenCalledOnce();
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
