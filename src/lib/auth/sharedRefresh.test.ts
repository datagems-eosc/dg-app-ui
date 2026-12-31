import type { Session } from "next-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getSession, getCsrfToken } = vi.hoisted(() => ({
  getSession: vi.fn(),
  getCsrfToken: vi.fn(),
}));
vi.mock("next-auth/react", () => ({ getSession, getCsrfToken }));

import {
  currentSession,
  ensureFreshToken,
  publishSession,
  renewRejectedToken,
} from "./sharedRefresh";

const SERVER_NOW = Date.parse("2026-12-30T12:00:00.000Z");

const sessionWith = (
  accessToken: string,
  secondsLeft: number,
  fields: Partial<Session> = {},
): Session => ({
  expires: "2027-01-29T12:00:00.000Z",
  user: { id: "user-1" },
  accessToken,
  accessTokenExpiresAt: SERVER_NOW + secondsLeft * 1000,
  serverTime: SERVER_NOW,
  ...fields,
});

const renewedSession = (fields: Partial<Session> = {}) =>
  sessionWith("next", 300, { serverTime: SERVER_NOW + 1, ...fields });

type LockCallback = () => Promise<unknown>;

const createLockManager = () => {
  let tail: Promise<unknown> = Promise.resolve();
  const request = vi.fn(
    (_name: string, { signal }: LockOptions, callback: LockCallback) => {
      const granted = tail.then(() => {
        signal?.throwIfAborted();
        return callback();
      });
      tail = granted.catch(() => {});
      const cancelled = new Promise<never>((_, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason));
      });
      return Promise.race([granted, cancelled]);
    },
  );
  return {
    request,
    holdFromAnotherTab: () => {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      tail = tail.then(() => held);
      return release;
    },
  };
};

let locks: ReturnType<typeof createLockManager>;

const useLocks = (value: unknown) =>
  Object.defineProperty(navigator, "locks", { value, configurable: true });

beforeEach(() => {
  vi.useFakeTimers({ now: SERVER_NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  getSession.mockReset();
  getCsrfToken.mockReset().mockResolvedValue("csrf");
  locks = createLockManager();
  useLocks(locks);
  publishSession(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the tab's session", () => {
  it("holds what was published until the session ends", () => {
    publishSession(sessionWith("current", 300));
    expect(currentSession()?.accessToken).toBe("current");

    publishSession(null);
    expect(currentSession()).toBeNull();
  });

  it("ignores a session read before the one it holds", () => {
    publishSession(renewedSession());
    publishSession(sessionWith("current", 40));

    expect(currentSession()?.accessToken).toBe("next");
  });

  it("ignores a late answer that still carries the replaced token", () => {
    publishSession(renewedSession());
    publishSession(
      sessionWith("current", 40, { serverTime: SERVER_NOW + 5_000 }),
    );

    expect(currentSession()?.accessToken).toBe("next");
  });

  it("accepts a renewed token stamped just before the reading it holds", () => {
    publishSession(
      sessionWith("current", 40, { serverTime: SERVER_NOW + 5_000 }),
    );
    publishSession(renewedSession());

    expect(currentSession()?.accessToken).toBe("next");
  });

  it("ignores an older session of another user", () => {
    publishSession(renewedSession());
    publishSession(sessionWith("theirs", 600, { user: { id: "user-2" } }));

    expect(currentSession()?.accessToken).toBe("next");
  });

  it("accepts a newer session of another user", () => {
    publishSession(renewedSession());
    publishSession(
      sessionWith("theirs", 40, {
        serverTime: SERVER_NOW + 5_000,
        user: { id: "user-2" },
      }),
    );

    expect(currentSession()?.accessToken).toBe("theirs");
  });
});

describe("ensureFreshToken", () => {
  it.each([
    ["enough time left", sessionWith("current", 120)],
    [
      "an unknown expiry",
      sessionWith("current", 0, { accessTokenExpiresAt: undefined }),
    ],
    ["no session", null],
  ])("does not wait with %s", (_label, session) => {
    publishSession(session);

    expect(ensureFreshToken()).toBeUndefined();
    expect(getSession).not.toHaveBeenCalled();
  });

  it("renews once for ten calls near expiry", async () => {
    publishSession(sessionWith("current", 40));
    getSession.mockResolvedValue(renewedSession());

    await Promise.all(Array.from({ length: 10 }, () => ensureFreshToken()));

    expect(getSession).toHaveBeenCalledTimes(1);
    expect(currentSession()?.accessToken).toBe("next");
    expect(ensureFreshToken()).toBeUndefined();
  });

  it.each([
    ["behind", -600_000],
    ["ahead", 600_000],
  ])("does not depend on a browser clock 10 minutes %s", (_label, skew) => {
    vi.setSystemTime(SERVER_NOW + skew);
    getSession.mockResolvedValue(renewedSession());

    publishSession(sessionWith("fresh", 120));
    expect(ensureFreshToken()).toBeUndefined();

    publishSession(null);
    publishSession(sessionWith("current", 40));
    expect(ensureFreshToken()).toBeInstanceOf(Promise);
  });

  it("counts from when the session arrived, not from when it was published again", () => {
    const session = sessionWith("current", 300);
    getSession.mockResolvedValue(renewedSession());
    publishSession(session);

    vi.advanceTimersByTime(270_000);
    publishSession(session);

    expect(ensureFreshToken()).toBeInstanceOf(Promise);
  });

  it.each([
    ["answers without a session", () => Promise.resolve(null)],
    ["throws", () => Promise.reject(new Error("offline"))],
    [
      "reports a failed renewal",
      () =>
        Promise.resolve(
          sessionWith("current", 40, {
            serverTime: SERVER_NOW + 1,
            error: "RefreshAccessTokenError",
          }),
        ),
    ],
  ])(
    "keeps the current token when the session request %s",
    async (_label, answer) => {
      publishSession(sessionWith("current", 40));
      getSession.mockImplementation(answer);

      await ensureFreshToken();

      expect(currentSession()?.accessToken).toBe("current");
    },
  );

  it("does not bring a token back after the session ended", async () => {
    publishSession(sessionWith("current", 40));
    let answer: (session: Session) => void = () => {};
    getSession.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );

    const waiting = ensureFreshToken();
    await vi.advanceTimersByTimeAsync(0);
    publishSession(null);
    answer(renewedSession());
    await waiting;

    expect(currentSession()).toBeNull();
  });

  it("stops waiting when the call is cancelled, and leaves the renewal to others", async () => {
    publishSession(sessionWith("current", 40));
    getSession.mockResolvedValue(renewedSession());
    const controller = new AbortController();

    const cancelled = ensureFreshToken(controller.signal);
    const other = ensureFreshToken();
    controller.abort();

    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    await other;
    expect(currentSession()?.accessToken).toBe("next");
  });

  it("does not start a renewal for a call that is already cancelled", async () => {
    publishSession(sessionWith("current", 40));

    await expect(ensureFreshToken(AbortSignal.abort())).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(getSession).not.toHaveBeenCalled();
  });
});

describe("sharing between tabs", () => {
  it("waits for the tab that renews before reading the session", async () => {
    publishSession(sessionWith("current", 40));
    getSession.mockResolvedValue(renewedSession());
    const release = locks.holdFromAnotherTab();

    const waiting = ensureFreshToken();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(getSession).not.toHaveBeenCalled();

    release();
    await waiting;
    expect(locks.request.mock.calls[0][0]).toBe("dg-token-refresh");
    expect(currentSession()?.accessToken).toBe("next");
  });

  it("stops waiting for a lock after 10 seconds", async () => {
    publishSession(sessionWith("current", 40));
    locks.holdFromAnotherTab();
    const settled = vi.fn();

    void ensureFreshToken()?.then(settled);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledOnce();
    expect(currentSession()?.accessToken).toBe("current");
  });

  it("gives the lock back when the session request does not answer", async () => {
    publishSession(sessionWith("current", 40));
    getSession.mockReturnValueOnce(new Promise(() => {}));

    const first = ensureFreshToken();
    await vi.advanceTimersByTimeAsync(10_000);
    await first;

    getSession.mockResolvedValue(renewedSession());
    await ensureFreshToken();
    expect(currentSession()?.accessToken).toBe("next");
  });

  it("still shares within the tab in a browser without locks", async () => {
    useLocks(undefined);
    publishSession(sessionWith("current", 40));
    getSession.mockResolvedValue(renewedSession());

    await Promise.all([ensureFreshToken(), ensureFreshToken()]);

    expect(getSession).toHaveBeenCalledTimes(1);
    expect(currentSession()?.accessToken).toBe("next");
  });
});

describe("renewRejectedToken", () => {
  const stubSessionPost = (answer: () => Response | Promise<Response>) => {
    const post = vi.fn(async (_url: string, _init?: RequestInit) => answer());
    vi.stubGlobal("fetch", post);
    return post;
  };

  it("uses the newer token the tab already holds", async () => {
    publishSession(renewedSession());

    expect((await renewRejectedToken("current"))?.accessToken).toBe("next");
    expect(getSession).not.toHaveBeenCalled();
  });

  it("renews the token the tab holds when that one is about to expire too", async () => {
    publishSession(sessionWith("next", 20));
    getSession.mockResolvedValue(
      sessionWith("latest", 300, { serverTime: SERVER_NOW + 1 }),
    );

    expect((await renewRejectedToken("current"))?.accessToken).toBe("latest");
    expect(getSession).toHaveBeenCalledTimes(1);
  });

  it("falls back to the token the tab holds when renewing it fails", async () => {
    publishSession(sessionWith("next", 20));
    getSession.mockRejectedValue(new Error("offline"));

    expect((await renewRejectedToken("current"))?.accessToken).toBe("next");
  });

  it.each([
    ["directly", []],
    ["after the first user signed out", [null]],
  ])(
    "answers with the session of another user who signed in %s while the renewal failed",
    async (_label, publishedBefore) => {
      publishSession(sessionWith("current", 180));
      let fail: (error: Error) => void = () => {};
      getSession.mockReturnValue(
        new Promise((_, reject) => {
          fail = reject;
        }),
      );

      const renewed = renewRejectedToken("current", "user-1");
      await vi.advanceTimersByTimeAsync(0);
      publishedBefore.forEach(publishSession);
      publishSession(
        sessionWith("theirs", 300, {
          serverTime: SERVER_NOW + 1,
          user: { id: "user-2" },
        }),
      );
      fail(new Error("offline"));

      expect((await renewed)?.accessToken).toBe("theirs");
    },
  );

  const refusedRenewal = (accessToken: string) =>
    sessionWith(accessToken, 180, { error: "RefreshAccessTokenError" });

  it.each<[string, Session | null]>([
    ["is refused", refusedRenewal("current")],
    ["yields no session", null],
  ])(
    "answers with the session of the same user who signed in again when the renewal %s",
    async (_label, answer) => {
      publishSession(sessionWith("current", 180));
      getSession.mockImplementation(async () => {
        publishSession(null);
        publishSession(sessionWith("fresh", 300));
        return answer;
      });

      const renewed = await renewRejectedToken("current", "user-1");

      expect(renewed?.accessToken).toBe("fresh");
      expect(renewed?.error).toBeUndefined();
    },
  );

  it("answers with the session of another user who signed in while the renewal was refused", async () => {
    publishSession(sessionWith("current", 180));
    getSession.mockImplementation(async () => {
      publishSession(sessionWith("theirs", 300, { user: { id: "user-2" } }));
      return refusedRenewal("current");
    });

    const renewed = await renewRejectedToken("current", "user-1");

    expect(renewed?.accessToken).toBe("theirs");
  });

  it("answers with another user's failed session that was held before the 401", async () => {
    publishSession({
      ...refusedRenewal("theirs"),
      user: { id: "user-2" },
    });
    getSession.mockResolvedValue(null);

    const renewed = await renewRejectedToken("current", "user-1");

    expect(renewed?.user?.id).toBe("user-2");
  });

  it("keeps a new token that expires before the rejected one", async () => {
    const rejected = sessionWith("current", 300);
    publishSession(rejected);
    getSession.mockResolvedValue(rejected);
    stubSessionPost(() =>
      Response.json(sessionWith("next", 120, { serverTime: SERVER_NOW + 1 })),
    );

    await renewRejectedToken("current");
    expect(currentSession()?.accessToken).toBe("next");

    publishSession({ ...rejected, serverTime: SERVER_NOW + 5_000 });
    expect(currentSession()?.accessToken).toBe("next");
  });

  it("uses the newer token another tab renewed, without telling the other tabs to read again", async () => {
    publishSession(sessionWith("current", 180));
    getSession.mockResolvedValue(renewedSession());
    const post = stubSessionPost(() => Response.json({}));

    expect((await renewRejectedToken("current"))?.accessToken).toBe("next");
    expect(getSession).toHaveBeenCalledWith({ broadcast: false });
    expect(post).not.toHaveBeenCalled();
  });

  it("asks for a new token when the session still holds the rejected one", async () => {
    window.__env = { ...window.__env, BASE_PATH: "/base" };
    publishSession(sessionWith("current", 180));
    getSession.mockResolvedValue(sessionWith("current", 180));
    const post = stubSessionPost(() => Response.json(renewedSession()));

    const answers = await Promise.all(
      Array.from({ length: 5 }, () => renewRejectedToken("current")),
    );
    window.__env = { ...window.__env, BASE_PATH: "" };

    expect(answers.map((session) => session?.accessToken)).toEqual(
      Array(5).fill("next"),
    );
    expect(post).toHaveBeenCalledTimes(1);
    const [url, init] = post.mock.calls[0];
    expect(url).toBe("/base/api/auth/session");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      csrfToken: "csrf",
      data: { forceRefresh: true },
    });
    expect(currentSession()?.accessToken).toBe("next");
  });

  it("does not ask again when the session already reports a failed renewal", async () => {
    getSession.mockResolvedValue(
      sessionWith("current", 40, { error: "RefreshAccessTokenError" }),
    );
    const post = stubSessionPost(() => Response.json({}));

    expect((await renewRejectedToken("current"))?.error).toBe(
      "RefreshAccessTokenError",
    );
    expect(post).not.toHaveBeenCalled();
  });

  it.each([
    ["the session has ended", () => Response.json({})],
    ["the endpoint refuses", () => Response.json({}, { status: 400 })],
    ["the request fails", () => Promise.reject(new TypeError("offline"))],
  ])("answers with no session when %s", async (_label, answer) => {
    publishSession(sessionWith("current", 180));
    getSession.mockResolvedValue(sessionWith("current", 180));
    stubSessionPost(answer);

    expect(await renewRejectedToken("current")).toBeNull();
    expect(currentSession()?.accessToken).toBe("current");
  });

  it("joins a renewal that already runs before expiry", async () => {
    publishSession(sessionWith("current", 40));
    getSession.mockResolvedValue(renewedSession());

    const [, session] = await Promise.all([
      ensureFreshToken(),
      renewRejectedToken("current"),
    ]);

    expect(session?.accessToken).toBe("next");
    expect(getSession).toHaveBeenCalledTimes(1);
  });

  it("asks for a new token when the renewal it waited for kept the rejected one", async () => {
    publishSession(sessionWith("current", 40));
    getSession.mockResolvedValue(sessionWith("current", 40));
    const post = stubSessionPost(() => Response.json(renewedSession()));

    const [, session] = await Promise.all([
      ensureFreshToken(),
      renewRejectedToken("current"),
    ]);

    expect(session?.accessToken).toBe("next");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("keeps the token out of web storage", async () => {
    publishSession(sessionWith("current", 40));
    getSession.mockResolvedValue(renewedSession());
    await ensureFreshToken();

    const stored = JSON.stringify([
      { ...window.localStorage },
      { ...window.sessionStorage },
    ]);
    expect(stored).not.toMatch(/current|next/);
  });
});
