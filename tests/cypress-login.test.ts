import assert from "node:assert/strict";
import { test } from "node:test";

type Login = (opts?: { keycloakOrigin?: string }) => void;

test("cy.login uses configured credentials without a fixture", async (t) => {
  let login: Login | undefined;
  const env: Record<string, string> = {
    USERNAME: "test-{enter}-user",
    PASSWORD: "test-{esc}-password",
  };
  const origin = t.mock.fn();
  const type = t.mock.fn();
  const chain = {
    as() {},
    click() {},
    first() {
      return chain;
    },
    should() {
      return chain;
    },
    type,
  };

  const cypress = {
    Commands: {
      add: (name: string, command: Login) => {
        if (name === "login") login = command;
      },
    },
    config: () => "http://localhost:3000",
    env: (name: string) => env[name],
  };
  const cy = {
    rewriteHeaders() {},
    clearCookies() {},
    clearLocalStorage() {},
    visit() {},
    contains: () => chain,
    get: () => chain,
    intercept: () => chain,
    on() {},
    origin,
    url: () => chain,
  };
  Object.assign(globalThis, { Cypress: cypress, cy });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "Cypress");
    Reflect.deleteProperty(globalThis, "cy");
  });

  await import("../cypress/support/commands");
  assert.ok(login);
  login({ keycloakOrigin: "https://identity.example.test" });
  assert.equal(origin.mock.callCount(), 1);
  const [originUrl, options, fillCredentials] = origin.mock.calls[0].arguments;
  assert.deepEqual(
    [originUrl, options],
    [
      "https://identity.example.test",
      { args: { username: env.USERNAME, password: env.PASSWORD } },
    ],
  );
  fillCredentials(options.args);
  assert.deepEqual(
    type.mock.calls.map((call) => call.arguments),
    [
      [env.USERNAME, { log: false, parseSpecialCharSequences: false }],
      [env.PASSWORD, { log: false, parseSpecialCharSequences: false }],
    ],
  );

  delete env.PASSWORD;
  assert.throws(
    () => login?.({ keycloakOrigin: "https://identity.example.test" }),
    {
      message:
        "No credentials found for cy.login(): set CYPRESS_USERNAME and CYPRESS_PASSWORD.",
    },
  );
  assert.equal(origin.mock.callCount(), 1);

  env.PASSWORD = "test-password";
  assert.throws(() => login?.(), {
    message: "Set CYPRESS_KEYCLOAK_ORIGIN before running cy.login().",
  });
  assert.equal(origin.mock.callCount(), 1);
});
