import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import {
  currentSession,
  principalOf,
  renewRejectedToken,
} from "./auth/sharedRefresh";
import { publicEnv } from "./env";
import { logError } from "./logger";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Utility function to handle base path in URLs
export function getBasePath(): string {
  return publicEnv("BASE_PATH", "");
}

// Utility function to create URLs with base path
export function createUrl(path: string): string {
  const basePath = getBasePath();
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${basePath}${cleanPath}`;
}

// Utility function for logout redirects with base path
export function getLogoutUrl(): string {
  return createUrl("/logout");
}

// Utility function for navigation with base path
export function getNavigationUrl(path: string): string {
  return createUrl(path);
}

/**
 * Decodes a JWT token and returns the payload
 */
export function decodeJWT(token: string): unknown {
  try {
    const base64Url = token.split(".")[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split("")
        .map((c) => `%${`00${c.charCodeAt(0).toString(16)}`.slice(-2)}`)
        .join(""),
    );
    return JSON.parse(jsonPayload);
  } catch (error) {
    logError("Failed to decode JWT token", error);
    return null;
  }
}

/**
 * Extracts user information from JWT token
 */
export function getUserFromToken(
  token: string,
): { name: string; email: string; preferred_username?: string } | null {
  const decoded = decodeJWT(token);
  if (!decoded || typeof decoded !== "object" || decoded === null) return null;

  const payload = decoded as Record<string, unknown>;

  return {
    name: String(payload.name || payload.preferred_username || "Unknown User"),
    email: String(payload.email || ""),
    preferred_username: payload.preferred_username
      ? String(payload.preferred_username)
      : undefined,
  };
}

/**
 * Returns the DataGEMS API base URL from environment variables.
 */
export function getApiBaseUrl(): string {
  return publicEnv("DATAGEMS_API_BASE_URL").trim().replace(/\/+$/, "");
}

/**
 * Optional, purely local policy for one authenticated request.
 *
 * It is a separate argument rather than part of `RequestInit` on purpose: it
 * says what this client may do about a 401, which is not a wire concern. No
 * field here is ever sent — not as a fetch option, not as a header, not in a
 * body. Callers that pass nothing keep the behaviour documented on
 * `fetchWithAuth` below, unchanged.
 */
export interface AuthRetryPolicy {
  /**
   * `false` returns the original 401 immediately: no second request and no
   * logout redirect. Unless the 401 reports no access, the session is renewed
   * in the background for the calls that follow. Used by mutations, so that
   * resubmitting stays a decision the caller makes with the outcome in hand.
   * This transport cannot tell which mutation outcomes are safe to repeat, and
   * for the genuinely uncertain ones a silent second attempt could duplicate
   * work the first attempt had already started.
   */
  readonly retryOn401?: boolean;
  /**
   * Refresh and retry only when the refreshed session still belongs to this
   * principal. A new token on its own does not establish that — signing in as
   * somebody else also produces one. When the refreshed `user.id` is absent or
   * different, the original 401 is returned: the request is not retried with
   * another account's credentials, and that account is not logged out either.
   */
  readonly expectedPrincipalId?: string;
  /**
   * `false` never signs out: when the refresh fails, yields the same token or
   * the retry is refused again, the last 401 received is returned for the
   * caller to classify. For a request whose 401 can also mean a refusal the
   * caller reports itself, such as a missing grant.
   */
  readonly signOutOnFailure?: boolean;
  /**
   * Cancels a call only while it waits for a session renewal before sending.
   * For a change that must finish once it has been submitted.
   */
  readonly cancelBeforeSending?: AbortSignal;
}

const abortError = (): DOMException =>
  new DOMException("The operation was aborted.", "AbortError");

/**
 * Only opted-in callers are checked. `fetch` rejects on an already-aborted
 * signal by itself, but everything between the two requests below is awaited
 * application code, and cancellation can land in any of those gaps: while
 * the renewal is pending, while the retry is in flight, or after the retry
 * settles but before this function resumes. Each gap ends in an effect a
 * superseded request must not have — a second request, a logout navigation, or
 * a stale response handed back — so each is checked.
 */
const throwIfAborted = (signal: AbortSignal | null | undefined): void => {
  if (signal?.aborted) throw abortError();
};

const fetchRejections = new WeakSet<object>();

/**
 * `fetch` itself, remembering what it rejected with. A rejection from `fetch`
 * means no response arrived; a `TypeError` raised by code around it is a bug
 * and must not be reported as an unreachable service.
 */
async function sendRequest(
  input: RequestInfo,
  init?: RequestInit,
): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (error) {
    if (typeof error === "object" && error !== null) fetchRejections.add(error);
    throw error;
  }
}

/** True when `error` is what `fetch` rejected with inside `fetchWithAuth`. */
export const isFetchRejection = (error: unknown): boolean =>
  typeof error === "object" && error !== null && fetchRejections.has(error);

const GATEWAY_NO_ACCESS = 101;

export const isNoAccessBody = (body: unknown): boolean =>
  body !== null &&
  typeof body === "object" &&
  (body as { code?: unknown }).code === GATEWAY_NO_ACCESS;

const reportsNoAccess = async (response: Response): Promise<boolean> => {
  try {
    return isNoAccessBody(await response.clone().json());
  } catch {
    return false;
  }
};

const bearerTokenOf = (init: RequestInit | undefined): string =>
  new Headers(init?.headers).get("Authorization")?.replace(/^Bearer\s+/i, "") ??
  "";

async function renewForLaterCalls(
  rejected: Response,
  rejectedToken: string,
): Promise<void> {
  if (await reportsNoAccess(rejected)) return;
  await renewRejectedToken(rejectedToken);
}

/**
 * Wrapper for fetch that handles auth on 401 responses:
 *   0. A 401 whose JSON body has top-level `code` 101 (no access) is handed
 *      back as it is: no refresh, no retry, no sign-out.
 *   1. Starts or joins the renewal shared by the whole browser
 *      (`auth/sharedRefresh.ts`).
 *   2. Retries the original request once with the fresh token.
 *   3. Only if the retry still returns 401 (or refresh itself failed) does
 *      the user get redirected to /logout.
 *   When the renewed session belongs to another user than the one signed in
 *   when the request was sent, the original 401 is handed back.
 *
 * Use this for all authenticated API calls in the browser.
 *
 * `policy` is optional and additive: omitting it selects exactly the behaviour
 * above, which is what every existing caller does. Supplying it opts into the
 * narrow guards described on `AuthRetryPolicy` — and only then is the abort
 * signal honoured at each await boundary, so no existing caller's timing
 * changes.
 */
export async function fetchWithAuth(
  input: RequestInfo,
  init?: RequestInit,
  policy?: AuthRetryPolicy,
): Promise<Response> {
  const optedIn = policy !== undefined;
  if (optedIn) throwIfAborted(init?.signal);

  const senderPrincipalId = principalOf(currentSession());
  let response = await sendRequest(input, init);

  if (response.status !== 401 || typeof window === "undefined") {
    return response;
  }

  const rejectedToken = bearerTokenOf(init);

  // No-replay callers stop here: the 401 is handed back exactly as received,
  // for the caller to classify. Nothing is resent or navigated.
  if (policy?.retryOn401 === false) {
    void renewForLaterCalls(response, rejectedToken);
    return response;
  }

  // "No access" is not an expired session: the Gateway sends some refusals as
  // 401 with code 101. Hand those back as they are, so a refusal
  // never refreshes or signs the user out. The body is read from a clone and
  // stays readable for the caller.
  if (await reportsNoAccess(response)) {
    return response;
  }

  // Without a sign-out, a failed renewal hands back the last 401 received.
  const giveUp = (last: Response) =>
    policy?.signOutOnFailure === false ? last : forceLogoutResponse();

  const freshSession = await renewRejectedToken(rejectedToken);

  // Cancelled while the refresh was in flight: no retry, and no redirect.
  if (optedIn) throwIfAborted(init?.signal);

  if (policy?.expectedPrincipalId !== undefined) {
    const refreshedPrincipalId = freshSession?.user?.id;
    if (
      typeof refreshedPrincipalId !== "string" ||
      refreshedPrincipalId.trim() === "" ||
      refreshedPrincipalId !== policy.expectedPrincipalId
    ) {
      // Missing or different principal. The original 401 goes back to the
      // caller: retrying would read one account's data with another's
      // credentials, and forcing a logout would sign out whoever has just
      // signed in. Re-authentication is the caller's decision, not ours.
      return response;
    }
  }

  const newToken = freshSession?.accessToken;
  const renewedPrincipalId = principalOf(freshSession);

  if (
    senderPrincipalId !== null &&
    renewedPrincipalId !== null &&
    renewedPrincipalId !== senderPrincipalId
  ) {
    return response;
  }

  if (!newToken || freshSession?.error || newToken === rejectedToken) {
    return giveUp(response);
  }

  const retryHeaders = new Headers(init?.headers);
  retryHeaders.set("Authorization", `Bearer ${newToken}`);
  if (retryHeaders.has("oauth2")) {
    retryHeaders.set("oauth2", newToken);
  }

  response = await sendRequest(input, { ...init, headers: retryHeaders });

  // Cancelled while the retry was in flight, or between its settlement and
  // this continuation. The retry has already been sent and is not undone —
  // that is not something a client can promise. What is guaranteed is that a
  // superseded operation has no further effect here: it does not navigate the
  // tab away, and it does not hand a late response back to a caller that has
  // moved on. Both remaining outcomes below are such effects, so the check
  // precedes them.
  if (optedIn) throwIfAborted(init?.signal);

  if (response.status === 401) {
    return giveUp(response);
  }

  return response;
}

export function redirectToLogout(): void {
  if (window.location.pathname !== getLogoutUrl()) {
    window.location.href = getLogoutUrl();
  }
}

function forceLogoutResponse(): Response {
  redirectToLogout();
  return new Response(null, { status: 401, statusText: "Unauthorized" });
}

/**
 * Convert bytes to MB
 */
export function bytesToMB(bytes: number): number {
  return bytes / (1024 * 1024);
}

/**
 * Convert MB to bytes
 */
export function mbToBytes(mb: number): number {
  return mb * 1024 * 1024;
}

/**
 * Format file size in human readable format
 */
export function formatFileSize(
  bytes: number | string | null | undefined,
): string {
  const size = typeof bytes === "string" ? Number.parseInt(bytes, 10) : bytes;

  if (typeof size !== "number" || !Number.isFinite(size)) return "N/A";

  const units = ["B", "KB", "MB", "GB", "TB"];
  let unitIndex = 0;
  let fileSize = size;

  while (fileSize >= 1024 && unitIndex < units.length - 1) {
    fileSize /= 1024;
    unitIndex++;
  }

  return `${fileSize.toFixed(1)} ${units[unitIndex]}`;
}

/**
 * Parse size string to bytes
 * Handles formats like "42.6 MB", "1.2 GB", "500 KB", etc.
 */
export function parseSizeString(sizeStr: string): number {
  if (!sizeStr || sizeStr === "N/A") return 0;

  const match = sizeStr.match(/^(\d+\.?\d*)\s*(B|KB|MB|GB|TB)?$/i);
  if (!match) return 0;

  const value = Number.parseFloat(match[1]);
  const unit = (match[2] || "B").toUpperCase();

  const multipliers = {
    B: 1,
    KB: 1024,
    MB: 1024 * 1024,
    GB: 1024 * 1024 * 1024,
    TB: 1024 * 1024 * 1024 * 1024,
  };

  return value * (multipliers[unit as keyof typeof multipliers] || 1);
}

/**
 * Format date in human-readable format
 * Returns strings like "Just now", "2 min ago", "1 hour ago", "2 days ago", etc.
 * After 3 days, returns the original date format.
 */
export function formatRelativeTime(date: string | Date): string {
  const now = new Date();
  const targetDate = typeof date === "string" ? new Date(date) : date;

  // Check if the date is valid
  if (Number.isNaN(targetDate.getTime())) {
    return "Invalid date";
  }

  const diffInSeconds = Math.floor(
    (now.getTime() - targetDate.getTime()) / 1000,
  );

  // Just now (less than 1 minute)
  if (diffInSeconds < 60) {
    return "Just now";
  }

  // Minutes
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) {
    return `${diffInMinutes} min ago`;
  }

  // Hours
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) {
    return `${diffInHours} hour${diffInHours === 1 ? "" : "s"} ago`;
  }

  // Days (only show "1 day ago", for 2+ days show date)
  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays === 1) {
    return "1 day ago";
  }

  // For 2+ days, return the original date format
  return targetDate.toLocaleString();
}

// Helper function to format date
export function formatDate(dateString?: string): string {
  if (!dateString) return "-";
  try {
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return "-";
    return date.toISOString().split("T")[0]; // Returns YYYY-MM-DD format
  } catch {
    return "-";
  }
}

// Helper function to get MIME type name
export function getMimeTypeName(mimeType?: string): string {
  if (!mimeType) return "-";
  const parts = mimeType.split("/");
  return parts.length > 1 ? parts[1] : parts[0];
}

/**
 * Cuts a long name in the middle, keeping its start and its end (`.csv`,
 * a hash suffix), which is what tells generated file names apart.
 */
export function middleEllipsis(text: string, max = 40): string {
  if (text.length <= max) return text;
  const tail = Math.ceil((max - 1) / 3);
  return `${text.slice(0, max - 1 - tail)}…${text.slice(-tail)}`;
}
