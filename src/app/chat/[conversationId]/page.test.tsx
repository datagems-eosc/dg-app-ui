import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ConversationChatPage from "./page";

vi.mock("../ChatPageContent", () => ({
  ChatPageContent: ({
    hideCollectionActions,
  }: {
    hideCollectionActions?: boolean;
  }) => <p>{hideCollectionActions ? "Removing hidden" : "Removing allowed"}</p>,
}));

describe("Conversation chat page", () => {
  it("lets the user remove single datasets from the selection", () => {
    render(<ConversationChatPage />);

    expect(screen.getByText("Removing allowed")).toBeInTheDocument();
  });
});
