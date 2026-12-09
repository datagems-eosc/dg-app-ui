// @vitest-environment node

import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("keeps sign-in unavailable when its Keycloak issuer is missing", async () => {
  vi.stubEnv("KEYCLOAK_ISSUER", "");
  vi.stubEnv("NEXTAUTH_URL", "https://app.example.test");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const { GET } = await import("./route");

  const response = await GET(
    new NextRequest("https://app.example.test/api/auth/providers"),
    { params: Promise.resolve({ nextauth: ["providers"] }) },
  );

  expect(response.status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
});
