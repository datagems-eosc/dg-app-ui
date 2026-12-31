# Code quality

Each check below runs from a `pnpm` script in `package.json`. The CI workflow runs them on every push and pull request to `main`, `develop` and `staging`, and the `pre-commit` hook runs part of them on a developer's machine. [Automations](automations.md) describes both.

## Checks

| Check | Tool and command | Where it runs |
| --- | --- | --- |
| Lint and format | Biome, `pnpm lint:biome:check` | CI and pre-commit |
| Types | TypeScript, `pnpm type-check` | CI and pre-commit |
| node:test suite | tsx, `pnpm test` | CI and pre-commit |
| Vitest suite | Vitest, `pnpm test:unit` | CI |
| Production build | Next.js, `pnpm build` | CI |
| Dependency audit | `pnpm audit --audit-level moderate` | CI, result printed in the job log |
| Static analysis | CodeQL | CodeQL workflow |

`pnpm lint:biome` writes Biome's formatting and lint changes to the files. The pre-commit hook also runs Biome in write mode on the staged files before it checks the whole project. The Biome rules are in [`biome.json`](https://github.com/datagems-eosc/dg-app-ui/blob/main/biome.json).

The CI build runs on Node 22, the version of the container image. The other CI checks run on Node 20.

## Static analysis

The CodeQL workflow analyses the JavaScript and TypeScript code with the `security-and-quality` query suite. It runs on push and pull request to `main`, `develop` and `staging`, and every Sunday at 00:00 UTC. Findings appear in the repository under Security › Code scanning. For the security model of the UI itself, see [Security](security.md).

## Code metrics

The Code Metrics workflow writes the number of TypeScript files and their line count to the summary of each run. See [Automations](automations.md#workflows).

## Conventions

The project's coding conventions are in [`frontend-engineering-guidelines.md`](https://github.com/datagems-eosc/dg-app-ui/blob/main/frontend-engineering-guidelines.md). The test layers and how to run them are in [Testing](qa.md).
