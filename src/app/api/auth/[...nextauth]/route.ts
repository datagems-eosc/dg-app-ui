/* eslint-disable */
// @ts-nocheck
import {
  TOKEN_RENEWAL_MARGIN_MS,
  TOKEN_RENEWAL_TIME_LIMIT_MS,
} from "@/lib/auth/tokenTiming";
import { getKeycloakIssuer, keycloakTokenUrl } from "@/lib/keycloak";

const NextAuth = require("next-auth").default;
const KeycloakProvider = require("next-auth/providers/keycloak").default;

// Simple logger for Next.js API routes (Pino doesn't work with Next.js runtime)
const logger = {
  info: (obj: any, msg?: string) => {
    const message = msg || JSON.stringify(obj);
    console.log(`[INFO] ${message}`, obj);
  },
  error: (obj: any, msg?: string) => {
    const message = msg || JSON.stringify(obj);
    console.error(`[ERROR] ${message}`, obj);
  },
};

const appBaseUrl =
  process.env.NEXT_PUBLIC_APP_BASE_URL ?? "http://localhost:3000";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
const fullBaseUrl = `${appBaseUrl}${basePath}`;

if (!process.env.NEXTAUTH_URL) {
  process.env.NEXTAUTH_URL = fullBaseUrl;
}

const issuer = getKeycloakIssuer();

const handler = issuer
  ? NextAuth({
      providers: [
        KeycloakProvider({
          clientId: process.env.KEYCLOAK_CLIENT_ID ?? "dg-app-ui",
          clientSecret: process.env.KEYCLOAK_CLIENT_SECRET ?? "",
          issuer,
          client: {
            token_endpoint_auth_method: "none", // PKCE public client
          },
          authorization: {
            params: {
              scope: "openid dg-app-api offline_access",
              pkce: true,
              redirect_uri: `${fullBaseUrl}/api/auth/callback/keycloak`,
            },
          },
          checks: ["pkce"],
        }),
      ],
      secret: process.env.NEXTAUTH_SECRET,
      session: {
        strategy: "jwt",
        maxAge: 30 * 24 * 60 * 60, // 30 days
      },
      callbacks: {
        async signIn() {
          return true;
        },
        async redirect({ url, baseUrl }) {
          const basePathForRedirect = process.env.NEXT_PUBLIC_BASE_PATH || "";
          const fullBaseUrlForRedirect = `${baseUrl}${basePathForRedirect}`;

          if (url.startsWith(fullBaseUrlForRedirect)) {
            return url;
          }

          if (url.startsWith("/")) {
            return `${fullBaseUrlForRedirect}${url}`;
          }

          if (url.startsWith(baseUrl)) {
            return url.replace(baseUrl, fullBaseUrlForRedirect);
          }

          return fullBaseUrlForRedirect;
        },
        async session({ session, token }) {
          if (token) {
            session.accessToken = token.access_token;
            session.user = token.user || session.user;
            session.serverTime = Date.now();
            if (token.expires_at) {
              session.accessTokenExpiresAt = token.expires_at * 1000;
            }

            if (token.error) {
              logger.error({ error: token.error }, "Session error");
              (session as any).error = token.error;
            }
          }
          return session;
        },
        async jwt({ token, account, user, trigger, session }) {
          if (account) {
            token.access_token = account.access_token;
            token.refresh_token = account.refresh_token;
            token.expires_at = account.expires_at;
            token.user = user;
            return token;
          }

          const renewalRequested =
            trigger === "update" && session?.forceRefresh === true;
          const hasTimeLeft =
            Date.now() < token.expires_at * 1000 - TOKEN_RENEWAL_MARGIN_MS;

          if (hasTimeLeft && !renewalRequested && !token.error) {
            return token;
          }

          logger.info(
            {
              expiresAt: new Date(token.expires_at * 1000),
              currentTime: new Date(),
            },
            "Renewing the access token",
          );
          return renewToken(token);
        },
      },
    })
  : () =>
      Response.json(
        { error: "The identity service is not configured." },
        { status: 503 },
      );

const FINISHED_RENEWAL_LIFETIME_MS = 10_000;

const renewalsByReplacedToken = new Map();

async function renewToken(token) {
  const { error: _previousError, ...currentToken } = token;
  try {
    return { ...currentToken, ...(await sharedRenewal(token)) };
  } catch {
    logger.error({}, "Error refreshing access token");
    return { ...currentToken, error: "RefreshAccessTokenError" };
  }
}

function sharedRenewal(token) {
  const replacedToken = token.access_token;
  if (!replacedToken) return requestRenewedTokens(token.refresh_token);

  const running = renewalsByReplacedToken.get(replacedToken);
  if (running) return running;

  const renewal = requestRenewedTokens(token.refresh_token);
  const forget = () => renewalsByReplacedToken.delete(replacedToken);
  renewalsByReplacedToken.set(replacedToken, renewal);
  renewal.then(() => {
    setTimeout(forget, FINISHED_RENEWAL_LIFETIME_MS);
  }, forget);
  return renewal;
}

async function requestRenewedTokens(refreshToken) {
  const response = await fetch(keycloakTokenUrl(issuer), {
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    method: "POST",
    body: new URLSearchParams({
      client_id: process.env.KEYCLOAK_CLIENT_ID ?? "dg-app-ui",
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
    signal: AbortSignal.timeout(TOKEN_RENEWAL_TIME_LIMIT_MS),
  });

  const renewedTokens = await response.json();

  if (!response.ok) {
    throw new Error(`Token refresh failed with status ${response.status}`);
  }

  logger.info("Token refresh successful");

  return {
    access_token: renewedTokens.access_token,
    expires_at: Math.floor(Date.now() / 1000 + renewedTokens.expires_in),
    refresh_token: renewedTokens.refresh_token ?? refreshToken,
  };
}

export { handler as GET, handler as POST };
