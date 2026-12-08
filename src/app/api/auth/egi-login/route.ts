import { type NextRequest, NextResponse } from "next/server";
import { getKeycloakIssuer, keycloakTokenUrl } from "@/lib/keycloak";

/**
 * Proxies EGI Check-in login requests to the OAuth endpoint to avoid CORS issues.
 * Accepts POST requests with x-www-form-urlencoded body.
 */
export async function POST(req: NextRequest) {
  const issuer = getKeycloakIssuer();
  if (!issuer) {
    return NextResponse.json(
      { error: "The identity service is not configured." },
      { status: 503 },
    );
  }
  try {
    const body = await req.text();
    const response = await fetch(keycloakTokenUrl(issuer), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    const data = await response.json();
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json(
      {
        error: "Proxy error",
      },
      { status: 500 },
    );
  }
}
