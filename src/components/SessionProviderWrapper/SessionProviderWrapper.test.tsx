import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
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
  window.sessionStorage.setItem(key, "process");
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
  expect(window.sessionStorage.getItem(key)).toBeNull();
  expect(window.localStorage.getItem("other-preference")).toBe("keep");
});
