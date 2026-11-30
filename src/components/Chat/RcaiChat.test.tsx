import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import RcaiChat from "./RcaiChat";

const useSession = vi.hoisted(() => vi.fn());
vi.mock("next-auth/react", () => ({ useSession, getSession: vi.fn() }));
vi.mock("@ui/chat/ChatInput", () => ({ ChatInput: () => null }));

afterEach(() => vi.unstubAllGlobals());

it("keeps loaded history and the WebSocket through a same-account token refresh", async () => {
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
  const close = vi.fn();
  const connect = vi.fn();
  vi.stubGlobal(
    "WebSocket",
    class {
      static OPEN = 1;
      static CONNECTING = 0;
      readyState = 1;
      close = close;
      constructor(url: string) {
        connect(url);
      }
    },
  );

  const { rerender } = render(<RcaiChat rcaiSessionId="chat-1" />);
  expect(await screen.findByText("Previously sent question")).toBeVisible();
  expect(connect).toHaveBeenCalledTimes(1);

  useSession.mockReturnValue({
    data: { accessToken: "next", user: { id: "user" } },
  });
  rerender(<RcaiChat rcaiSessionId="chat-1" />);

  expect(screen.getByText("Previously sent question")).toBeVisible();
  expect(history).toHaveBeenCalledTimes(1);
  expect(connect).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
});
