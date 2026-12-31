import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockUseSession = vi.fn();
const mockGetSession = vi.fn();

vi.mock("next-auth/react", () => ({
  useSession: () => mockUseSession(),
  getSession: () => mockGetSession(),
}));

import { publishSession } from "@/lib/auth/sharedRefresh";
import { useApi } from "./useApi";

/**
 * Running SQL with an expired access token. The session and `fetch` are the
 * mocked boundaries; `makeRequest`, `fetchWithAuth` and the power-search
 * gateway run as in the application.
 *
 * The Gateway answers 401 before forwarding a run: a plain 401 from its token
 * check, code 110 when the token can no longer be exchanged, code 101 when the
 * caller lacks the grant. None of them has started the query.
 */

const API_BASE = "https://gateway.test/dg";
const PRINCIPAL = "0d6f2a3c-1b44-4e9a-8f07-52c1a7d9e380";
const OTHER_PRINCIPAL = "f19c5b02-77ae-4d31-9c5e-2a840be6f1cc";
const REQUEST = { query: "SELECT t.x FROM {{arg1}} t", arguments: [] };

interface FetchCall {
  readonly url: string;
  readonly init?: RequestInit;
}

const createFetch = (handler: (call: number) => Response) => {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return handler(calls.length);
    }),
  );
  return calls;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const bearer = (call: FetchCall | undefined) =>
  new Headers(call?.init?.headers).get("Authorization");

const session = (accessToken: string, id = PRINCIPAL, error?: string) => ({
  accessToken,
  user: { id },
  ...(error === undefined ? {} : { error }),
});

const evaluate = () =>
  renderHook(() => useApi()).result.current.powerSearchGateway.evaluate(
    REQUEST as never,
  );

beforeEach(() => {
  publishSession(null);
  vi.clearAllMocks();
  window.__env = { ...window.__env, DATAGEMS_API_BASE_URL: API_BASE };
  mockUseSession.mockReturnValue({
    status: "authenticated",
    data: session("old-token"),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("running SQL with an expired token", () => {
  it("renews the session and runs the query once with the new token", async () => {
    mockGetSession.mockResolvedValue(session("new-token"));
    const calls = createFetch((call) =>
      call === 1 ? new Response(null, { status: 401 }) : json({ id: "run-1" }),
    );

    expect(await evaluate()).toEqual({ kind: "ran", id: "run-1" });
    expect(calls).toHaveLength(2);
    expect(bearer(calls[0])).toBe("Bearer old-token");
    expect(bearer(calls[1])).toBe("Bearer new-token");
  });

  it("renews and runs once when the token can no longer be exchanged", async () => {
    mockGetSession.mockResolvedValue(session("new-token"));
    const calls = createFetch((call) =>
      call === 1 ? json({ code: 110 }, 401) : json({ id: "run-2" }),
    );

    expect(await evaluate()).toEqual({ kind: "ran", id: "run-2" });
    expect(calls).toHaveLength(2);
  });

  it.each([
    [
      "the renewed session belongs to another user",
      session("new-token", OTHER_PRINCIPAL),
    ],
    [
      "the renewal failed",
      session("new-token", PRINCIPAL, "RefreshAccessTokenError"),
    ],
    ["the token did not change", session("old-token")],
  ])(
    "reports the session as ended without a second run when %s",
    async (_label, fresh) => {
      mockGetSession.mockResolvedValue(fresh);
      const calls = createFetch(() => new Response(null, { status: 401 }));

      expect(await evaluate()).toEqual({ kind: "signed-out" });
      expect(calls).toHaveLength(1);
    },
  );

  it("keeps a missing grant a refusal without renewing", async () => {
    mockGetSession.mockResolvedValue(session("new-token"));
    const calls = createFetch(() => json({ code: 101 }, 401));

    expect(await evaluate()).toEqual({ kind: "refused" });
    expect(calls).toHaveLength(1);
  });
});
