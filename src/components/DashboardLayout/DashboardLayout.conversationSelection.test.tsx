import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readConversationSelection,
  storeConversationSelection,
} from "@/lib/chatSelection/conversationSelection";
import {
  chatUrlForDatasets,
  readChatSelection,
} from "@/lib/chatSelection/handover";
import DashboardLayout from "./DashboardLayout";

const api = {
  hasToken: true,
  deleteConversation: vi.fn(),
  queryConversations: vi.fn().mockResolvedValue({ items: [] }),
};
const signOut = vi.fn();

vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => ({ refreshAllCollections: vi.fn() }),
}));
vi.mock("@/hooks/useApi", () => ({ useApi: () => api }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { user: { name: "Test" } } }),
  signOut: (...args: unknown[]) => signOut(...args),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/chat",
}));
vi.mock("@ui/MainHeader", () => ({ MainHeader: () => null }));
vi.mock("@ui/SidebarHeader", () => ({
  SidebarHeader: ({ onLogout }: { onLogout: () => void }) => (
    <button type="button" onClick={onLogout}>
      Sign out
    </button>
  ),
}));
vi.mock("@ui/SidebarContent", () => ({
  SidebarContent: ({
    onDeleteConversation,
  }: {
    onDeleteConversation: (id: string, name: string) => void;
  }) => (
    <button
      type="button"
      onClick={() => onDeleteConversation(CONV, "Rainfall chat")}
    >
      Delete chat
    </button>
  ),
}));
vi.mock("../CollectionSettingsModal", () => ({ default: () => null }));

const A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";
const CONV = "c0ffee00-0000-4000-8000-0000000000e1";
const OTHER = "c0ffee00-0000-4000-8000-0000000000e2";
const ME = "user-1";

describe("DashboardLayout – a conversation's tab selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    storeConversationSelection(CONV, ME, [A]);
    storeConversationSelection(OTHER, ME, [A]);
  });

  afterEach(() => sessionStorage.clear());

  const confirmDelete = async () => {
    await userEvent.click(screen.getByRole("button", { name: "Delete chat" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
  };

  it("removes a deleted conversation's selection, and only that one", async () => {
    api.deleteConversation.mockResolvedValue({});
    render(<DashboardLayout>page</DashboardLayout>);

    await confirmDelete();

    await waitFor(() => expect(readConversationSelection(CONV, ME)).toBeNull());
    expect(readConversationSelection(OTHER, ME)).toEqual([A]);
  });

  it("keeps the selection when the delete fails", async () => {
    api.deleteConversation.mockRejectedValue(new Error("502"));
    render(<DashboardLayout>page</DashboardLayout>);

    await confirmDelete();

    await waitFor(() =>
      expect(
        screen.getByText("Failed to delete conversation"),
      ).toBeInTheDocument(),
    );
    expect(readConversationSelection(CONV, ME)).toEqual([A]);
  });

  it("removes every chat selection this tab keeps on sign-out", async () => {
    const longList = Array.from(
      { length: 60 },
      (_, i) => `00000000-0000-4000-8000-${i.toString(16).padStart(12, "0")}`,
    );
    const url = chatUrlForDatasets(longList, ME);
    render(<DashboardLayout>page</DashboardLayout>);

    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));

    expect(readConversationSelection(CONV, ME)).toBeNull();
    expect(readConversationSelection(OTHER, ME)).toBeNull();
    expect(
      readChatSelection(new URLSearchParams(url.split("?")[1]), ME),
    ).toEqual([]);
    expect(signOut).toHaveBeenCalledOnce();
  });
});
