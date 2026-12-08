// @vitest-environment node

import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const request = () =>
  new NextRequest("https://app.example.test/api/auth/egi-login", {
    method: "POST",
    body: "grant_type=authorization_code&code=sample",
  });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("sends the EGI token request to the configured identity realm", async () => {
  vi.stubEnv("KEYCLOAK_ISSUER", "https://identity.example.test/realms/test/");
  const fetch = vi.fn().mockResolvedValue(Response.json({}));
  vi.stubGlobal("fetch", fetch);

  const response = await POST(request());

  expect(response.status).toBe(200);
  expect(fetch).toHaveBeenCalledWith(
    "https://identity.example.test/realms/test/protocol/openid-connect/token",
    expect.objectContaining({ method: "POST" }),
  );
});

it("fails before forwarding the token request if Keycloak is not configured", async () => {
  vi.stubEnv("KEYCLOAK_ISSUER", "");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);

  expect((await POST(request())).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
});
