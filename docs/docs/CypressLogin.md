# Sign-in in Cypress tests

The Cypress specs in `cypress/e2e/` run against a running UI and sign in through Keycloak, the identity provider of the DataGEMS AAI. This page describes how the specs sign in and how to run them.

## How the specs sign in

The sign-in flow moves between two origins: the UI and Keycloak. Keycloak sets its cookies on its own origin, and browsers apply SameSite and third-party cookie rules to them. The test support code prepares the test browser for this flow in four ways. None of them changes the UI or Keycloak.

### Browser profile

`cypress.config.ts` gives Chromium-family test browsers a dedicated user data directory: the one Cypress supplies, or `.cypress_profile` in the project root when Cypress supplies none. The test browser does not share a profile with the developer's own browser.

### Header rewriting

`cy.rewriteHeaders()` intercepts every response during a test and rewrites its `Set-Cookie` headers. A cookie with `SameSite=Lax` or `SameSite=Strict`, or with no `SameSite` attribute, gets `SameSite=None; Secure`. The test browser then keeps the Keycloak cookies across the cross-origin flow.

### Cross-origin interactions with `cy.origin()`

Commands on the Keycloak pages run inside `cy.origin(<keycloak-origin>, ...)`, which Cypress requires for commands on a second origin.

### Stubbed script

Before the sign-in starts, `cy.login()` answers requests for the `authChecker.js` script on the Keycloak origin with a small inert module. Inside `cy.origin()`, it ignores uncaught exceptions that name that script or a blocked autofocus. Any other exception fails the test.

## Reusable helpers

The helpers are in `cypress/support/commands.ts`:

- `cy.rewriteHeaders()` rewrites `Set-Cookie` headers, as above.
- `cy.login(opts?)` signs in with the account in `CYPRESS_USERNAME` and `CYPRESS_PASSWORD`. It accepts `keycloakOrigin` and `visitPath` to override the Keycloak origin and the page it starts from.

`cy.login()` runs these steps:

1. Checks that the credentials, the Keycloak origin and the base URL are set, and otherwise stops with a message that names the variable to set.
2. Calls `cy.rewriteHeaders()` and clears cookies and local storage.
3. Opens the UI's root page and waits for "Sign in to DataGEMS".
4. Stubs `authChecker.js` and clicks **Sign in**.
5. On the Keycloak origin, follows "Or sign in with", types the username and password without logging them, and submits the form.
6. Waits for the app to return from the identity provider.

`cypress/support/e2e.ts` adds a global `beforeEach`. It clears cookies and local storage, sets the viewport to 1200 by 1000 pixels and calls `cy.login()`. Set `CYPRESS_AUTO_LOGIN=false` to skip the automatic sign-in.

## Environment variables

Set all of them for the same environment.

| Variable | Purpose |
| --- | --- |
| `CYPRESS_BASE_URL` | Origin of the UI under test, for example `https://ui.example.org` |
| `CYPRESS_KEYCLOAK_ORIGIN` | Origin of the Keycloak server, for example `https://identity.example.org` |
| `CYPRESS_USERNAME` | Username of the test account |
| `CYPRESS_PASSWORD` | Password of the test account |
| `CYPRESS_DATAGEMS_API_BASE_URL` | Gateway base URL, used by the context-grant specs |
| `CYPRESS_AUTO_LOGIN` | `false` turns off the sign-in in the global `beforeEach` |

Keep the credentials out of the repository and out of logs. Pass them through the shell environment or the secret store of the machine that runs the specs.

## Running the specs

From the repository root:

```bash
pnpm exec cypress run    # headless, all specs
pnpm exec cypress open   # interactive runner
```

`pnpm exec cypress run --spec cypress/e2e/dataset-search.cy.ts` runs one spec.

## Writing a spec

- A spec that signs in by itself calls `cy.rewriteHeaders()` before it visits the UI. `cy.login()` does this.
- Commands on a Keycloak page go inside `cy.origin()`.
- When `cy.login()` stops before opening the UI, set the variable its message names.

## References

- `cypress.config.ts`: browser launch settings.
- `cypress/support/commands.ts`: `cy.rewriteHeaders()` and `cy.login()`.
- `cypress/support/e2e.ts`: the global `beforeEach`.
- `cypress/e2e/`: the specs.

The sign-in flow of the UI itself is described in [Security](security.md#sign-in).
