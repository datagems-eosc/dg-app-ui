import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import RcaiChat from "./RcaiChat";

const useSession = vi.hoisted(() => vi.fn());
vi.mock("next-auth/react", () => ({ useSession, getSession: vi.fn() }));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: () => false,
}));

afterEach(() => vi.unstubAllGlobals());

function mockChat() {
  useSession.mockReturnValue({
    data: { accessToken: "first", user: { id: "user" } },
  });
  const history = vi.fn(async () =>
    Response.json({
      messages: [
        { id: "message-1", content: "Previously sent question", role: "user" },
      ],
    }),
  );
  vi.stubGlobal("fetch", history);
  const sockets: TestSocket[] = [];
  class TestSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 3;
    readyState = TestSocket.CONNECTING;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    send = vi.fn();
    close = vi.fn(() => {
      this.readyState = TestSocket.CLOSED;
    });

    constructor(readonly url: string) {
      sockets.push(this);
    }

    open() {
      this.readyState = TestSocket.OPEN;
      this.onopen?.();
    }

    drop() {
      this.readyState = TestSocket.CLOSED;
      this.onclose?.();
    }
  }
  vi.stubGlobal("WebSocket", TestSocket);
  return { history, sockets };
}

it.each(["open", "connecting"])(
  "keeps loaded history and the %s WebSocket through a same-account token refresh",
  async (state) => {
    const { history, sockets } = mockChat();

    const { rerender } = render(<RcaiChat rcaiSessionId="chat-1" />);
    expect(await screen.findByText("Previously sent question")).toBeVisible();
    expect(sockets).toHaveLength(1);
    if (state === "open") act(() => sockets[0].open());

    useSession.mockReturnValue({
      data: { accessToken: "next", user: { id: "user" } },
    });
    rerender(<RcaiChat rcaiSessionId="chat-1" />);

    expect(screen.getByText("Previously sent question")).toBeVisible();
    expect(history).toHaveBeenCalledTimes(1);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].close).not.toHaveBeenCalled();
  },
);

it("reconnects a dropped WebSocket with the refreshed token and keeps the conversation", async () => {
  const { history, sockets } = mockChat();

  const { rerender, unmount } = render(<RcaiChat rcaiSessionId="chat-1" />);
  expect(await screen.findByText("Previously sent question")).toBeVisible();
  expect(sockets).toHaveLength(1);
  act(() => sockets[0].open());
  act(() => sockets[0].drop());

  useSession.mockReturnValue({
    data: { accessToken: "next", user: { id: "user" } },
  });
  rerender(<RcaiChat rcaiSessionId="chat-1" />);

  expect(sockets).toHaveLength(2);
  const reconnected = sockets[1];
  const url = new URL(reconnected.url);
  expect(url.pathname).toBe("/ws/chat/");
  expect(url.searchParams.get("token")).toBe("next");
  act(() => reconnected.open());
  expect(reconnected.send).toHaveBeenNthCalledWith(
    1,
    JSON.stringify({ session_id: "chat-1" }),
  );
  expect(screen.getByText("Previously sent question")).toBeVisible();
  expect(history).toHaveBeenCalledTimes(1);

  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "Next question" } });
  fireEvent.keyPress(input, { key: "Enter", charCode: 13 });

  expect(reconnected.send).toHaveBeenNthCalledWith(
    2,
    JSON.stringify({ message: "Next question", session_id: "chat-1" }),
  );
  expect(screen.getByText("Next question")).toBeVisible();
  expect(screen.queryByText("WebSocket not connected")).not.toBeInTheDocument();

  unmount();
  expect(reconnected.close).toHaveBeenCalledTimes(1);
});

it.each([
  {
    change: "the account changes",
    account: { accessToken: "second-account", user: { id: "another-user" } },
    chatId: "chat-1",
  },
  {
    change: "the conversation changes",
    account: { accessToken: "first", user: { id: "user" } },
    chatId: "chat-2",
  },
])(
  "loads a new conversation and closes the old socket when $change",
  async ({ account, chatId }) => {
    const { history, sockets } = mockChat();

    const { rerender } = render(<RcaiChat rcaiSessionId="chat-1" />);
    expect(await screen.findByText("Previously sent question")).toBeVisible();

    useSession.mockReturnValue({ data: account });
    rerender(<RcaiChat rcaiSessionId={chatId} />);

    await waitFor(() => expect(sockets).toHaveLength(2));
    expect(sockets[0].close).toHaveBeenCalledTimes(1);
    expect(history).toHaveBeenCalledTimes(2);
    expect(history).toHaveBeenLastCalledWith(
      expect.stringContaining(`/chats/${chatId}/`),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: `Bearer ${account.accessToken}`,
        }),
      }),
    );
  },
);

it("closes the socket without connecting again on sign-out", async () => {
  const { history, sockets } = mockChat();

  const { rerender } = render(<RcaiChat rcaiSessionId="chat-1" />);
  expect(await screen.findByText("Previously sent question")).toBeVisible();

  useSession.mockReturnValue({ data: null });
  rerender(<RcaiChat rcaiSessionId="chat-1" />);

  expect(sockets).toHaveLength(1);
  expect(sockets[0].close).toHaveBeenCalledTimes(1);
  expect(history).toHaveBeenCalledTimes(1);
});
