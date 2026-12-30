# Testing

The UI has five test layers. Each runs with a `pnpm` command from the repository root.

| Layer and location | Runner | Command | Runs in |
| --- | --- | --- | --- |
| Unit tests, `tests/*.test.ts` and `tests/*.test.mjs` | node:test through tsx | `pnpm test` | CI |
| Component and module tests, `src/**/*.test.{ts,tsx}` | Vitest, jsdom, Testing Library | `pnpm test:unit` | CI |
| Stories, `src/**/*.stories.*` | Vitest with the Storybook plugin, headless Chromium | `pnpm exec vitest run --project storybook` | local |
| Browser journeys, `tests/browser/` | Playwright | `pnpm test:browser:<name>` | local |
| End-to-end specs, `cypress/e2e/` | Cypress | `pnpm exec cypress run` | local |

## Unit and component tests

`pnpm test` runs the files in `tests/` with the Node.js test runner. `pnpm test:unit` runs the Vitest suite defined in `vitest.unit.config.ts`. A path argument narrows the run to matching files, for example `pnpm test:unit src/lib/gatewayError`. Two scripts run focused subsets of the Vitest suite: `pnpm test:onboarding` for adding datasets and `pnpm test:dataset-permissions` for dataset access.

## Stories

The `storybook` project in `vitest.config.ts` renders each story in headless Chromium through Playwright. Install the browser once with `pnpm exec playwright install chromium`. [Storybook](storybook.md) describes the stories.

## Browser journeys

Each script under `tests/browser/` starts the Next.js development server, opens the UI in a headless browser and checks one journey against a synthetic session and synthetic Gateway responses. No account or network access is needed. To use a development server that is already running, set `DG_BROWSER_BASE_URL` to its loopback address. The scripts are:

- `pnpm test:browser:collection-actions`
- `pnpm test:browser:dataset-permissions`
- `pnpm test:browser:onboarding`
- `pnpm test:browser:power-user-sql`

Each run reports a result per check and exits with a non-zero code when a check fails. The `README.md` files under `tests/browser/` list the options and prerequisites.

## End-to-end specs

The Cypress specs run against a running UI and sign in through Keycloak. [Sign-in in Cypress tests](CypressLogin.md) lists the environment variables they need. `pnpm exec cypress open` starts the interactive runner.
