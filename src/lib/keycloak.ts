import { serverEnv } from "@/lib/env";

export function getKeycloakIssuer(): string | null {
  const issuer = serverEnv("KEYCLOAK_ISSUER").trim().replace(/\/+$/, "");
  if (!URL.canParse(issuer)) return null;
  const url = new URL(issuer);
  if (!["http:", "https:"].includes(url.protocol)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return issuer;
}

export const keycloakTokenUrl = (issuer: string) =>
  `${issuer}/protocol/openid-connect/token`;
