import type { Session } from "next-auth";
import { getCsrfToken, getSession } from "next-auth/react";
import { publicEnv } from "@/lib/env";
import { logError } from "@/lib/logger";
import { readablePrincipalId } from "@/lib/sessionPrincipal";
import {
  TOKEN_RENEWAL_MARGIN_MS,
  TOKEN_RENEWAL_TIME_LIMIT_MS,
} from "./tokenTiming";

const LOCK_NAME = "dg-token-refresh";

interface TabSession {
  readonly session: Session;
  readonly serverClockOffset: number;
  readonly replacedToken?: string;
}

interface Renewal {
  readonly rejectedToken?: string;
  readonly result: Promise<Session | null>;
}

let tabSession: TabSession | null = null;
let endedSessions = 0;
let runningRenewal: Renewal | null = null;

export const currentSession = (): Session | null => tabSession?.session ?? null;

export const principalOf = (session: Session | null): string | null =>
  readablePrincipalId(session?.user?.id);

const difference = (left: number | undefined, right: number | undefined) =>
  left === undefined || right === undefined ? 0 : left - right;

const isReadBefore = (incoming: Session, held: Session) =>
  difference(incoming.serverTime, held.serverTime) < 0;

const isSameReading = (incoming: Session, held: Session) =>
  incoming.serverTime !== undefined &&
  incoming.serverTime === held.serverTime &&
  incoming.accessToken === held.accessToken;

const isOutdated = (
  incoming: Session,
  { session, replacedToken }: TabSession,
) => {
  if (principalOf(incoming) !== principalOf(session)) {
    return isReadBefore(incoming, session);
  }
  if (incoming.accessToken && incoming.accessToken === replacedToken) {
    return true;
  }
  const expiresLaterBy = difference(
    incoming.accessTokenExpiresAt,
    session.accessTokenExpiresAt,
  );
  return expiresLaterBy === 0
    ? isReadBefore(incoming, session)
    : expiresLaterBy < 0;
};

const hold = (session: Session) => {
  const held = tabSession;
  tabSession = {
    session,
    serverClockOffset: (session.serverTime ?? Date.now()) - Date.now(),
    replacedToken:
      held?.session.accessToken === session.accessToken
        ? held?.replacedToken
        : held?.session.accessToken,
  };
};

export function publishSession(session: Session | null): void {
  if (session === null) {
    tabSession = null;
    endedSessions += 1;
    return;
  }
  if (
    tabSession &&
    (isSameReading(session, tabSession.session) ||
      isOutdated(session, tabSession))
  ) {
    return;
  }
  hold(session);
}

const holdRenewed = (session: Session, rejectedToken?: string) => {
  const held = currentSession();
  const replacesRejected =
    rejectedToken !== undefined &&
    held?.accessToken === rejectedToken &&
    principalOf(session) === principalOf(held);
  if (replacesRejected) hold(session);
  else publishSession(session);
};

const needsRenewal = (): boolean => {
  const expiresAt = tabSession?.session.accessTokenExpiresAt;
  if (!tabSession || expiresAt === undefined) return false;
  const serverNow = Date.now() + tabSession.serverClockOffset;
  return expiresAt - serverNow < TOKEN_RENEWAL_MARGIN_MS;
};

const rejectedOnAbort = (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });

async function underTabLock<T>(
  signal: AbortSignal,
  work: () => Promise<T>,
): Promise<T> {
  if (!navigator.locks) return await work();
  return await navigator.locks.request(LOCK_NAME, { signal }, work);
}

async function withinTimeLimit<T>(
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const limit = new AbortController();
  const timer = setTimeout(
    () => limit.abort(new Error("The session renewal timed out.")),
    TOKEN_RENEWAL_TIME_LIMIT_MS,
  );
  try {
    return await underTabLock(limit.signal, () =>
      Promise.race([work(limit.signal), rejectedOnAbort(limit.signal)]),
    );
  } finally {
    clearTimeout(timer);
  }
}

async function requestNewToken(signal: AbortSignal): Promise<Session | null> {
  const response = await fetch(
    `${publicEnv("BASE_PATH", "")}/api/auth/session`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        csrfToken: await getCsrfToken(),
        data: { forceRefresh: true },
      }),
      signal,
    },
  );
  const session: Session = await response.json();
  return session.accessToken ? session : null;
}

async function replaceRejectedToken(
  rejectedToken: string,
  signal: AbortSignal,
): Promise<Session | null> {
  const shared = await getSession({ broadcast: false });
  if (!shared || shared.error || shared.accessToken !== rejectedToken) {
    return shared;
  }
  return requestNewToken(signal);
}

function startRenewal(
  work: (signal: AbortSignal) => Promise<Session | null>,
  rejectedToken?: string,
): Renewal {
  const endedBefore = endedSessions;
  const run = async () => {
    try {
      const session = await withinTimeLimit(work);
      if (endedSessions !== endedBefore) return null;
      if (session?.accessToken && !session.error) {
        holdRenewed(session, rejectedToken);
      }
      return session;
    } catch (error) {
      logError("Session renewal failed", error);
      return null;
    } finally {
      runningRenewal = null;
    }
  };
  const renewal = { rejectedToken, result: run() };
  runningRenewal = renewal;
  return renewal;
}

export function ensureFreshToken(
  signal?: AbortSignal | null,
): Promise<void> | undefined {
  if (!needsRenewal()) return undefined;
  if (signal?.aborted) return Promise.reject(signal.reason);

  const renewal = runningRenewal ?? startRenewal(() => getSession());
  const finished = renewal.result.then(() => {});
  return signal ? Promise.race([finished, rejectedOnAbort(signal)]) : finished;
}

const isRenewed = (
  session: Session | null,
  rejectedToken: string,
): session is Session =>
  Boolean(session?.accessToken) &&
  session?.accessToken !== rejectedToken &&
  !session?.error;

const belongsToAnotherUser = (
  session: Session,
  senderPrincipalId: string | null,
) => senderPrincipalId !== null && principalOf(session) !== senderPrincipalId;

export async function renewRejectedToken(
  rejectedToken: string,
  senderPrincipalId: string | null = null,
): Promise<Session | null> {
  while (runningRenewal && runningRenewal.rejectedToken !== rejectedToken) {
    await runningRenewal.result;
  }

  if (isRenewed(currentSession(), rejectedToken)) {
    await ensureFreshToken();
    return currentSession();
  }

  const renewal =
    runningRenewal ??
    startRenewal(
      (signal) => replaceRejectedToken(rejectedToken, signal),
      rejectedToken,
    );
  const renewed = await renewal.result;
  if (isRenewed(renewed, rejectedToken)) return renewed;

  const held = currentSession();
  const signedInMeanwhile =
    held &&
    (isRenewed(held, rejectedToken) ||
      belongsToAnotherUser(held, senderPrincipalId));
  return signedInMeanwhile ? held : renewed;
}
