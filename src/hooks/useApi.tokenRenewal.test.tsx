import { renderHook } from "@testing-library/react";
import type { Session } from "next-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { useSession, getSession, redirectToLogout } = vi.hoisted(() => ({
  redirectToLogout: vi.fn(),
  useSession: vi.fn(),
  getSession: vi.fn(),
}));
vi.mock("next-auth/react", () => ({
  useSession,
  getSession,
  getCsrfToken: async () => "csrf",
}));

vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils")>()),
  redirectToLogout,
}));

import { ApiErrorMessage } from "@/lib/apiErrors";
import { publishSession } from "@/lib/auth/sharedRefresh";
import { commonErrorBody } from "@/lib/gatewayError.fixtures";
import { useApi } from "./useApi";

type Api = ReturnType<typeof useApi>;

const sessionWith = (
  accessToken: string,
  secondsLeft: number,
  userId = "user-1",
): Session => ({
  expires: "",
  accessToken,
  accessTokenExpiresAt: Date.now() + secondsLeft * 1000,
  serverTime: Date.now(),
  user: { id: userId },
});

const signIn = (session: Session) =>
  useSession.mockReturnValue({ status: "authenticated", data: session });

const signOut = () =>
  useSession.mockReturnValue({ status: "unauthenticated", data: null });

const stubFetch = () => {
  const tokens: (string | null)[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      if (input === "/api/auth/session") return Response.json({});
      init?.signal?.throwIfAborted();
      const headers = new Headers(init?.headers);
      tokens.push(headers.get("Authorization"));
      expect(headers.get("Authorization")).toBe(
        `Bearer ${headers.get("oauth2")}`,
      );
      return Response.json({ permissions: [] });
    }),
  );
  return tokens;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  window.__env = {
    ...window.__env,
    DATAGEMS_API_BASE_URL: "https://gateway.test",
  };
  window.history.replaceState({}, "", "/datasets");
  publishSession(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Gateway calls near token expiry", () => {
  it("sends at once when the token has enough time left", async () => {
    signIn(sessionWith("current", 120));
    const tokens = stubFetch();
    const { result } = renderHook(() => useApi());

    await result.current.getPrincipalPermissions();

    expect(tokens).toEqual(["Bearer current"]);
    expect(getSession).not.toHaveBeenCalled();
  });

  it("renews once for ten calls and sends all of them, and a later call of another component, with the new token", async () => {
    signIn(sessionWith("current", 40));
    getSession.mockImplementation(async () => sessionWith("next", 300));
    const tokens = stubFetch();
    const first = renderHook(() => useApi());
    const second = renderHook(() => useApi());

    await Promise.all(
      Array.from({ length: 10 }, () =>
        first.result.current.getPrincipalPermissions(),
      ),
    );
    await second.result.current.getPrincipalPermissions();

    expect(tokens).toEqual(Array(11).fill("Bearer next"));
    expect(getSession).toHaveBeenCalledOnce();
  });

  it("keeps the new token when a component mounts with the older session", async () => {
    signIn(sessionWith("current", 40));
    getSession.mockImplementation(async () => sessionWith("next", 300));
    const tokens = stubFetch();
    await renderHook(() => useApi()).result.current.getPrincipalPermissions();

    await renderHook(() => useApi()).result.current.getPrincipalPermissions();

    expect(tokens).toEqual(["Bearer next", "Bearer next"]);
  });

  it("sends the current token when the renewal fails", async () => {
    signIn(sessionWith("current", 40));
    getSession.mockResolvedValue(null);
    const tokens = stubFetch();
    const { result } = renderHook(() => useApi());

    await result.current.getPrincipalPermissions();

    expect(tokens).toEqual(["Bearer current"]);
    expect(window.location.pathname).toBe("/datasets");
  });

  it("does not send when the renewed session belongs to another user", async () => {
    signIn(sessionWith("current", 40));
    getSession.mockImplementation(async () =>
      sessionWith("theirs", 300, "user-2"),
    );
    const tokens = stubFetch();
    const { result } = renderHook(() => useApi());

    await expect(result.current.getPrincipalPermissions()).rejects.toThrow(
      ApiErrorMessage.NO_AUTH_TOKEN,
    );
    expect(tokens).toEqual([]);
  });

  it("keeps sending while the session is being read again", async () => {
    const session = sessionWith("current", 120);
    signIn(session);
    const tokens = stubFetch();
    const { result, rerender } = renderHook(() => useApi());
    const { getPrincipalPermissions } = result.current;

    useSession.mockReturnValue({ status: "loading", data: null });
    rerender();
    await getPrincipalPermissions();

    expect(tokens).toEqual(["Bearer current"]);
  });

  it("does not send when the session ends during the wait", async () => {
    signIn(sessionWith("current", 40));
    let renewed: (session: Session) => void = () => {};
    getSession.mockReturnValue(
      new Promise((resolve) => {
        renewed = resolve;
      }),
    );
    const tokens = stubFetch();
    const { result, rerender } = renderHook(() => useApi());
    const { getPrincipalPermissions } = result.current;

    const call = getPrincipalPermissions();
    signOut();
    rerender();
    renewed(sessionWith("next", 300));

    await expect(call).rejects.toThrow(ApiErrorMessage.NO_AUTH_TOKEN);
    expect(tokens).toEqual([]);
  });

  it.each<[string, (api: Api, signal: AbortSignal) => Promise<unknown>]>([
    [
      "a read",
      (api, signal) =>
        api.datasetMetadata.read(
          "3f0c2f7e-7a41-4f0a-9d55-0d8f0a6b7c11",
          signal,
        ),
    ],
    [
      "an addition to a collection",
      (api, signal) =>
        api.addDatasetToUserCollection("collection", "dataset", signal),
    ],
  ])("does not send %s cancelled during the wait", async (_label, start) => {
    signIn(sessionWith("current", 40));
    let renewed: (session: null) => void = () => {};
    getSession.mockReturnValue(
      new Promise((resolve) => {
        renewed = resolve;
      }),
    );
    const tokens = stubFetch();
    const { result } = renderHook(() => useApi());
    const controller = new AbortController();

    const call = start(result.current, controller.signal);
    controller.abort();
    renewed(null);

    await expect(call).rejects.toMatchObject({ name: "AbortError" });
    expect(tokens).toEqual([]);
  });
});

describe("dataset upload", () => {
  interface Answer {
    readonly status: number;
    readonly body?: unknown;
  }
  const accepted: Answer = { status: 200, body: ["/stored/readings.csv"] };
  const expired: Answer = { status: 401 };

  const stubXhr = (...answers: Answer[]) => {
    const tokens: string[] = [];
    class FakeXhr {
      status = 0;
      responseText = "";
      upload = { addEventListener: () => undefined };
      private listeners: Record<string, () => void> = {};
      addEventListener(type: string, listener: () => void) {
        this.listeners[type] = listener;
      }
      open() {}
      setRequestHeader(name: string, value: string) {
        if (name === "Authorization") tokens.push(value);
      }
      send(body: FormData) {
        expect(body.get("file1")).toBeInstanceOf(File);
        const answer = answers[tokens.length - 1];
        this.status = answer.status;
        this.responseText = answer.body ? JSON.stringify(answer.body) : "";
        this.listeners.load();
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    return tokens;
  };

  const upload = () =>
    renderHook(() => useApi()).result.current.uploadDatasetFiles([
      new File(["a,b"], "readings.csv"),
    ]);

  beforeEach(() => {
    stubFetch();
  });

  it("renews before an upload that starts near expiry", async () => {
    signIn(sessionWith("current", 40));
    getSession.mockImplementation(async () => sessionWith("next", 300));
    const tokens = stubXhr(accepted);

    await expect(upload()).resolves.toEqual(["/stored/readings.csv"]);
    expect(tokens).toEqual(["Bearer next"]);
  });

  it("renews once and sends the files once more after a 401", async () => {
    signIn(sessionWith("current", 180));
    getSession.mockImplementation(async () => sessionWith("next", 300));
    const tokens = stubXhr(expired, accepted);

    await expect(upload()).resolves.toEqual(["/stored/readings.csv"]);
    expect(tokens).toEqual(["Bearer current", "Bearer next"]);
    expect(redirectToLogout).not.toHaveBeenCalled();
  });

  it("shows a refusal for lack of access without renewing or signing out", async () => {
    signIn(sessionWith("current", 180));
    const tokens = stubXhr({
      status: 401,
      body: commonErrorBody({ code: 101, message: "insufficient rights" }),
    });

    await expect(upload()).rejects.toThrow("insufficient rights");
    expect(tokens).toHaveLength(1);
    expect(getSession).not.toHaveBeenCalled();
    expect(redirectToLogout).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<Session> | null]>([
    ["yields no session", null],
    [
      "reports an error",
      {
        accessToken: "next",
        error: "RefreshAccessTokenError",
        user: { id: "user-1" },
      },
    ],
  ])("signs out when the renewal %s", async (_label, renewed) => {
    signIn(sessionWith("current", 180));
    getSession.mockResolvedValue(renewed);
    const tokens = stubXhr(expired);

    await expect(upload()).rejects.toThrow(ApiErrorMessage.NO_AUTH_TOKEN);
    expect(tokens).toHaveLength(1);
    expect(redirectToLogout).toHaveBeenCalledOnce();
  });

  it("signs out when the second attempt is rejected", async () => {
    signIn(sessionWith("current", 180));
    getSession.mockImplementation(async () => sessionWith("next", 300));
    const tokens = stubXhr(expired, expired);

    await expect(upload()).rejects.toThrow(ApiErrorMessage.NO_AUTH_TOKEN);
    expect(tokens).toHaveLength(2);
    expect(redirectToLogout).toHaveBeenCalledOnce();
  });

  it.each<[string, Partial<Session>]>([
    ["signed in", {}],
    [
      "has a session that failed to renew",
      { error: "RefreshAccessTokenError" },
    ],
  ])(
    "neither resends nor signs out when another user %s",
    async (_label, fields) => {
      signIn(sessionWith("current", 180));
      getSession.mockImplementation(async () => ({
        ...sessionWith("theirs", 300, "user-2"),
        ...fields,
      }));
      const tokens = stubXhr(expired);

      await expect(upload()).rejects.toThrow(ApiErrorMessage.NO_AUTH_TOKEN);
      expect(tokens).toHaveLength(1);
      expect(redirectToLogout).not.toHaveBeenCalled();
    },
  );

  const refuseRenewalAfterSignInOf = (session: Session) =>
    getSession.mockImplementation(async () => {
      publishSession(null);
      publishSession(session);
      return {
        ...sessionWith("current", 180),
        error: "RefreshAccessTokenError",
      };
    });

  it("neither resends nor signs out when another user signs in while the renewal is refused", async () => {
    signIn(sessionWith("current", 180));
    refuseRenewalAfterSignInOf(sessionWith("theirs", 300, "user-2"));
    const tokens = stubXhr(expired);

    await expect(upload()).rejects.toThrow(ApiErrorMessage.NO_AUTH_TOKEN);
    expect(tokens).toHaveLength(1);
    expect(redirectToLogout).not.toHaveBeenCalled();
  });

  it("sends the files with the new sign-in of the same user when the renewal is refused", async () => {
    signIn(sessionWith("current", 180));
    refuseRenewalAfterSignInOf(sessionWith("fresh", 300));
    const tokens = stubXhr(expired, accepted);

    await expect(upload()).resolves.toEqual(["/stored/readings.csv"]);
    expect(tokens).toEqual(["Bearer current", "Bearer fresh"]);
    expect(redirectToLogout).not.toHaveBeenCalled();
  });
});
