import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  readConversationSelection,
  storeConversationSelection,
} from "@/lib/chatSelection/conversationSelection";
import LogoutPage from "./page";

const signOut = vi.fn();
vi.mock("next-auth/react", () => ({
  signOut: (...args: unknown[]) => signOut(...args),
}));

const CONV = "c0ffee00-0000-4000-8000-0000000000f1";
const A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";

describe("LogoutPage", () => {
  it("removes every conversation's tab selection before signing out", () => {
    storeConversationSelection(CONV, "user-1", [A]);

    render(<LogoutPage />);

    expect(readConversationSelection(CONV, "user-1")).toBeNull();
    expect(signOut).toHaveBeenCalledOnce();
  });
});
