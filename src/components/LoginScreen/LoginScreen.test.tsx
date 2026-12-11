import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  readConversationSelection,
  storeConversationSelection,
} from "@/lib/chatSelection/conversationSelection";
import {
  chatUrlForDatasets,
  readChatSelection,
} from "@/lib/chatSelection/handover";
import LoginScreen from "./LoginScreen";

const signOut = vi.fn();
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: { user: { name: "Test User" } },
    status: "authenticated",
  }),
  signIn: vi.fn(),
  signOut: (...args: unknown[]) => signOut(...args),
}));

const CONV = "c0ffee00-0000-4000-8000-0000000000d1";
const A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";
const longList = Array.from(
  { length: 60 },
  (_, i) => `00000000-0000-4000-8000-${i.toString(16).padStart(12, "0")}`,
);

describe("LoginScreen", () => {
  it("removes every chat selection this tab keeps before signing out", () => {
    storeConversationSelection(CONV, "user-1", [A]);
    const url = chatUrlForDatasets(longList, "user-1");
    render(<LoginScreen />);

    fireEvent.click(screen.getByRole("button", { name: /Sign out/ }));

    expect(readConversationSelection(CONV, "user-1")).toBeNull();
    expect(
      readChatSelection(new URLSearchParams(url.split("?")[1]), "user-1"),
    ).toEqual([]);
    expect(signOut).toHaveBeenCalledOnce();
  });
});
