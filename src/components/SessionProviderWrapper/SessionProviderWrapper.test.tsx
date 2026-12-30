import { render } from "@testing-library/react";
import { useEffect } from "react";
import { expect, it, vi } from "vitest";
import { currentSession } from "@/lib/auth/sharedRefresh";
import SessionProviderWrapper from "./SessionProviderWrapper";

const { useSession } = vi.hoisted(() => ({ useSession: vi.fn() }));
vi.mock("next-auth/react", () => ({
  useSession,
  signIn: vi.fn(),
  SessionProvider: ({ children }: { children: React.ReactNode }) => children,
}));

it("clears metadata workflow references when the app signs out", () => {
  const key = 'metadata-update:["https://gateway.example","user","dataset"]';
  window.localStorage.setItem(key, "process");
  window.localStorage.setItem("other-preference", "keep");
  useSession.mockReturnValue({ status: "authenticated", data: {} });
  const app = (
    <SessionProviderWrapper>
      <main>App</main>
    </SessionProviderWrapper>
  );
  const { rerender } = render(app);
  expect(window.localStorage.getItem(key)).toBe("process");

  useSession.mockReturnValue({ status: "unauthenticated", data: null });
  rerender(
    <SessionProviderWrapper>
      <main>App</main>
    </SessionProviderWrapper>,
  );
  expect(window.localStorage.getItem(key)).toBeNull();
  expect(window.localStorage.getItem("other-preference")).toBe("keep");
});

it("shares the session with request code before request effects run, and forgets it on sign-out", () => {
  const tokensSeen: unknown[] = [];
  function RequestOnMount() {
    useEffect(() => {
      tokensSeen.push(currentSession()?.accessToken);
    }, []);
    return null;
  }
  const app = () => (
    <SessionProviderWrapper>
      <RequestOnMount />
    </SessionProviderWrapper>
  );
  useSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "token" },
  });
  const { rerender } = render(app());
  expect(tokensSeen).toEqual(["token"]);

  useSession.mockReturnValue({ status: "loading", data: null });
  rerender(app());
  expect(currentSession()?.accessToken).toBe("token");

  useSession.mockReturnValue({ status: "unauthenticated", data: null });
  rerender(app());
  expect(currentSession()).toBeNull();
});
