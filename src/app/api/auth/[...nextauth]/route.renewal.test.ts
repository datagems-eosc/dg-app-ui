// @vitest-environment node

import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import type { WorkUnitStore } from "next/dist/server/app-render/work-unit-async-storage.external";
import { NextRequest } from "next/server";
import { decode, encode } from "next-auth/jwt";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  Object.assign(globalThis, { AsyncLocalStorage });
});

const SECRET = "test-secret";
const ORIGIN = "https://app.example.test";
const SESSION_URL = `${ORIGIN}/api/auth/session`;
const COOKIE = "__Secure-next-auth.session-token";
const NOW = new Date("2026-12-30T12:00:00.000Z");
const nowInSeconds = NOW.getTime() / 1000;

type Handler = (
  request: NextRequest,
  context: { params: Promise<{ nextauth: string[] }> },
) => Promise<Response>;

type InRequestScope = (
  request: NextRequest,
  handle: () => Promise<Response>,
) => Promise<Response>;

let route: { GET: Handler; POST: Handler };
let inRequestScope: InRequestScope;
const tokenEndpoint = vi.fn();

const renewed = (accessToken: string) =>
  Response.json({
    access_token: accessToken,
    refresh_token: `refresh-of-${accessToken}`,
    expires_in: 300,
  });

const cookieWith = async (fields: Record<string, unknown>) => {
  const token = await encode({
    secret: SECRET,
    token: {
      access_token: "current",
      refresh_token: "refresh",
      expires_at: nowInSeconds + 300,
      user: { id: "user-1" },
      ...fields,
    },
  });
  return `${COOKIE}=${token}`;
};

const params = (action: string) => ({
  params: Promise.resolve({ nextauth: [action] }),
});

const send = (method: "GET" | "POST", request: NextRequest, action: string) =>
  inRequestScope(request, () => route[method](request, params(action)));

const readSession = async (cookie: string) => {
  const response = await send(
    "GET",
    new NextRequest(SESSION_URL, { headers: { cookie } }),
    "session",
  );
  return { response, body: await response.json() };
};

const storedToken = (response: Response) => {
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${COOKIE}=`));
  return decode({
    secret: SECRET,
    token: cookie?.slice(COOKIE.length + 1).split(";")[0],
  });
};

const sessionCookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${COOKIE}=`))
    ?.split(";")[0] ?? "";

const updateSession = async (cookie: string, data: unknown) => {
  const csrf = await send(
    "GET",
    new NextRequest(`${ORIGIN}/api/auth/csrf`),
    "csrf",
  );
  const { csrfToken } = await csrf.json();
  const csrfCookie = csrf.headers.getSetCookie()[0].split(";")[0];
  const response = await send(
    "POST",
    new NextRequest(SESSION_URL, {
      method: "POST",
      headers: {
        cookie: `${csrfCookie}; ${cookie}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ csrfToken, data }),
    }),
    "session",
  );
  return { response, body: await response.json() };
};

beforeAll(async () => {
  const { workAsyncStorage } = await import(
    "next/dist/server/app-render/work-async-storage.external"
  );
  const { workUnitAsyncStorage } = await import(
    "next/dist/server/app-render/work-unit-async-storage.external"
  );
  inRequestScope = (request, handle) =>
    workAsyncStorage.run({ route: "/api/auth" } as WorkStore, () =>
      workUnitAsyncStorage.run(
        {
          type: "request",
          phase: "render",
          cookies: request.cookies,
          headers: request.headers,
        } as unknown as WorkUnitStore,
        handle,
      ),
    );
});

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date", "setTimeout"] });
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("KEYCLOAK_ISSUER", "https://keycloak.example.test/realms/dev");
  vi.stubEnv("NEXTAUTH_URL", ORIGIN);
  vi.stubEnv("NEXTAUTH_SECRET", SECRET);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  tokenEndpoint.mockReset();
  tokenEndpoint.mockImplementation(async () => renewed("next"));
  vi.stubGlobal("fetch", tokenEndpoint);
  vi.resetModules();
  route = (await import("./route")) as unknown as typeof route;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([
  [70, "current", 0],
  [40, "next", 1],
  [0, "next", 1],
])(
  "with %i seconds left answers with the %s token",
  async (left, accessToken, renewals) => {
    const { body } = await readSession(
      await cookieWith({ expires_at: nowInSeconds + left }),
    );

    expect(body.accessToken).toBe(accessToken);
    expect(tokenEndpoint).toHaveBeenCalledTimes(renewals);
  },
);

it("tells the browser when the token expires and what time the server has", async () => {
  const { body } = await readSession(await cookieWith({}));

  expect(body).toMatchObject({
    accessTokenExpiresAt: NOW.getTime() + 300_000,
    serverTime: NOW.getTime(),
  });
});

it("leaves the expiry out when the token has none", async () => {
  tokenEndpoint.mockRejectedValue(new Error("offline"));

  const { body } = await readSession(
    await cookieWith({ expires_at: undefined }),
  );

  expect(body).not.toHaveProperty("accessTokenExpiresAt");
});

it("clears an earlier renewal error once a renewal succeeds", async () => {
  tokenEndpoint.mockResolvedValueOnce(new Response("{}", { status: 503 }));
  const failed = await readSession(
    await cookieWith({ expires_at: nowInSeconds + 40 }),
  );
  expect(failed.body).toMatchObject({
    accessToken: "current",
    error: "RefreshAccessTokenError",
  });

  const recovered = await readSession(sessionCookieOf(failed.response));

  expect(recovered.body.accessToken).toBe("next");
  expect(recovered.body).not.toHaveProperty("error");
  expect(await storedToken(recovered.response)).not.toHaveProperty("error");
});

it("tries again after a failed renewal even when the token has time left", async () => {
  const { body } = await readSession(
    await cookieWith({ error: "RefreshAccessTokenError" }),
  );

  expect(body.accessToken).toBe("next");
  expect(body).not.toHaveProperty("error");
});

it("renews a token with time left when asked to, and copies nothing else", async () => {
  const { response, body } = await updateSession(await cookieWith({}), {
    forceRefresh: true,
    accessToken: "injected",
    access_token: "injected",
    user: { id: "somebody-else" },
  });

  expect(body).toMatchObject({ accessToken: "next", user: { id: "user-1" } });
  const stored = await storedToken(response);
  expect(stored).toMatchObject({
    access_token: "next",
    user: { id: "user-1" },
  });
  expect(stored).not.toHaveProperty("forceRefresh");
});

it.each([
  ["another value", { forceRefresh: "true" }],
  ["other fields only", { user: { id: "somebody-else" } }],
  ["no data", undefined],
])("changes nothing on a session update with %s", async (_label, data) => {
  const { body } = await updateSession(await cookieWith({}), data);

  expect(body).toMatchObject({
    accessToken: "current",
    user: { id: "user-1" },
  });
  expect(tokenEndpoint).not.toHaveBeenCalled();
});

it("renews once for requests that carry the same token together", async () => {
  const cookie = await cookieWith({ expires_at: nowInSeconds + 40 });

  const answers = await Promise.all([
    readSession(cookie),
    readSession(cookie),
    updateSession(cookie, { forceRefresh: true }),
  ]);

  expect(answers.map(({ body }) => body.accessToken)).toEqual([
    "next",
    "next",
    "next",
  ]);
  expect(tokenEndpoint).toHaveBeenCalledTimes(1);
});

it("answers a late request with the old cookie from the finished renewal for 10 seconds", async () => {
  const cookie = await cookieWith({ expires_at: nowInSeconds + 40 });
  await readSession(cookie);

  vi.advanceTimersByTime(9_000);
  expect((await readSession(cookie)).body.accessToken).toBe("next");
  expect(tokenEndpoint).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(1_001);
  await readSession(cookie);
  expect(tokenEndpoint).toHaveBeenCalledTimes(2);
});

it("starts a new renewal after a failed one", async () => {
  tokenEndpoint.mockRejectedValueOnce(new Error("offline"));
  const cookie = await cookieWith({ expires_at: nowInSeconds + 40 });

  expect((await readSession(cookie)).body.error).toBe(
    "RefreshAccessTokenError",
  );
  expect((await readSession(cookie)).body.accessToken).toBe("next");
});

it("renews a new token that is rejected right after a renewal", async () => {
  const first = await readSession(
    await cookieWith({ expires_at: nowInSeconds + 40 }),
  );
  tokenEndpoint.mockResolvedValueOnce(renewed("third"));

  const { body } = await updateSession(sessionCookieOf(first.response), {
    forceRefresh: true,
  });

  expect(body.accessToken).toBe("third");
});

it("never shares a renewal between sessions without an access token", async () => {
  tokenEndpoint
    .mockResolvedValueOnce(renewed("for-user-1"))
    .mockResolvedValueOnce(renewed("for-user-2"));
  const [first, second] = await Promise.all([
    readSession(await cookieWith({ access_token: undefined, expires_at: 0 })),
    readSession(
      await cookieWith({
        access_token: undefined,
        expires_at: 0,
        user: { id: "user-2" },
      }),
    ),
  ]);

  expect(first.body.accessToken).not.toBe(second.body.accessToken);
});
