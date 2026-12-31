# Developer onboarding

This page is for developers who run or change the UI. People using DataGEMS start at the [User Guide](user-guide.md).

## Prerequisites

- Node.js 20 or later. `.nvmrc` names version 20.
- pnpm 10. The `packageManager` field in `package.json` pins the exact version, which Corepack can install.
- A Keycloak realm and a Gateway to connect to. [Configuration](configuration.md) describes the settings.

## Run locally

1. Clone the [repository](https://github.com/datagems-eosc/dg-app-ui) and run `pnpm install`.
2. Create `.env.local` in the repository root with at least these values:

    ```dotenv
    PUBLIC_DATAGEMS_API_BASE_URL=https://gateway.example.org
    KEYCLOAK_ISSUER=https://identity.example.org/realms/datagems
    NEXTAUTH_URL=http://localhost:3000
    NEXTAUTH_SECRET=<a long random value>
    ```

3. Register `http://localhost:3000/api/auth/callback/keycloak` as a redirect URI of the Keycloak client, `dg-app-ui` by default.
4. Run `pnpm dev` and open `http://localhost:3000`.

Before the development server starts, the `predev` script runs `env.sh`. It reads `env.defaults.sh` and `.env.local` and writes the public values to `public/__env.js`, which the page loads as `window.__env`. [Configuration](configuration.md#runtime-configuration) lists the variables.

## Commands

Run them from the repository root.

| Command | Effect |
| --- | --- |
| `pnpm dev` | Development server on port 3000 |
| `pnpm build` | Production build |
| `pnpm start` | Serves the production build |
| `pnpm lint:biome` | Lints and formats with Biome, fixing files in place |
| `pnpm type-check` | TypeScript check |
| `pnpm test` | node:test suite |
| `pnpm test:unit` | Vitest suite |
| `pnpm storybook` | Storybook on port 6006 |

## Where things are

| Path | Contents |
| --- | --- |
| `src/app` | Routes and pages (Next.js App Router) |
| `src/components` | Feature components, one folder per feature |
| `src/components/ui` | Shared primitives; stories sit next to the components |
| `src/hooks/useApi.ts` | Gateway calls |
| `src/lib` | Adapters, parsers and helpers |
| `src/config/featureFlags.ts` | Feature flags and their defaults |
| `tests`, `cypress` | Test suites outside `src` |
| `docs` | This documentation site |

## Conventions

The coding conventions are in [`frontend-engineering-guidelines.md`](https://github.com/datagems-eosc/dg-app-ui/blob/main/frontend-engineering-guidelines.md). Commit messages follow the form `DG-<number> | <subject>`, which the `commit-msg` hook checks. Before writing a component, look for an existing one in the [Design System](storybook.md). [Code Quality](code-quality.md) and [Testing](qa.md) list the checks that run on each change.

## Keep in touch

Follow the DataGEMS channels for news and material:

- [GitHub](https://github.com/datagems-eosc/)
- [Instagram](https://www.instagram.com/datagems_eosc)
- [X](https://x.com/datagems_eosc)
- [YouTube](https://www.youtube.com/@DataGEMS-65n)
- [LinkedIn](https://www.linkedin.com/company/eosc-datagems)
- [Facebook](https://www.facebook.com/datagems.eosc/)
