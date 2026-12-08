/* eslint-disable */
// @ts-nocheck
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

            if (token.error) {
              logger.error({ error: token.error }, "Session error");
              (session as any).error = token.error;
            }
          }
          return session;
        },
        async jwt({ token, account, user }) {
          if (account) {
            token.access_token = account.access_token;
            token.refresh_token = account.refresh_token;
            token.expires_at = account.expires_at;
            token.user = user;
            return token;
          }

          if (Date.now() < token.expires_at * 1000 - 30000) {
            return token;
          }

          logger.info(
            {
              expiresAt: new Date(token.expires_at * 1000),
              currentTime: new Date(),
            },
            "Access token expired, attempting refresh",
          );
          return refreshAccessToken(token);
        },
      },
    })
  : () =>
      Response.json(
        { error: "The identity service is not configured." },
        { status: 503 },
      );

/**
 * Takes a token, and returns a new token with updated
 * `access_token` and `expires_at`. If an error occurs,
 * returns the old token and an error property
 */
async function refreshAccessToken(token) {
  try {
    const url = keycloakTokenUrl(issuer);

    const response = await fetch(url, {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      method: "POST",
      body: new URLSearchParams({
        client_id: process.env.KEYCLOAK_CLIENT_ID ?? "dg-app-ui",
        grant_type: "refresh_token",
        refresh_token: token.refresh_token,
      }),
    });

    const refreshedTokens = await response.json();

    if (!response.ok) {
      throw new Error(`Token refresh failed with status ${response.status}`);
    }

    logger.info("Token refresh successful");

    return {
      ...token,
      access_token: refreshedTokens.access_token,
      expires_at: Math.floor(Date.now() / 1000 + refreshedTokens.expires_in),
      refresh_token: refreshedTokens.refresh_token ?? token.refresh_token, // Fall back to old refresh token, but note that
      // many providers give a new refresh token when you use the old one
    };
  } catch {
    logger.error({}, "Error refreshing access token");
    return {
      ...token,
      error: "RefreshAccessTokenError",
    };
  }
}

export { handler as GET, handler as POST };
