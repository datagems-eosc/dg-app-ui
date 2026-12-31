# Automations

GitHub Actions workflows in the repository build, check and publish the UI. Git hooks run part of the same checks on a developer's machine before each commit.

## Workflows

The workflow files are in [`.github/workflows/`](https://github.com/datagems-eosc/dg-app-ui/tree/main/.github/workflows).

| Workflow | Trigger | Result |
| --- | --- | --- |
| [`ci.yml`](https://github.com/datagems-eosc/dg-app-ui/blob/main/.github/workflows/ci.yml) | Push and pull request to `main`, `develop`, `staging` | Production build, lint, type check, tests and dependency audit |
| [`codeql.yml`](https://github.com/datagems-eosc/dg-app-ui/blob/main/.github/workflows/codeql.yml) | Push and pull request to the same branches, and Sundays 00:00 UTC | CodeQL analysis in Security › Code scanning |
| [`code-metrics.yml`](https://github.com/datagems-eosc/dg-app-ui/blob/main/.github/workflows/code-metrics.yml) | Push and pull request to the same branches, and manual start | Line and file counts in the run summary |
| [`docker-publish.yml`](https://github.com/datagems-eosc/dg-app-ui/blob/main/.github/workflows/docker-publish.yml) | Push to `main` or `develop`, and Git tags `v*.*.*` | Container image in the GitHub Container Registry |
| [`deploy-docs-on-demand.yml`](https://github.com/datagems-eosc/dg-app-ui/blob/main/.github/workflows/deploy-docs-on-demand.yml) | Manual start with a version | This documentation site |

### CI

The "Production build" job installs the locked dependencies on Node 22 and runs `pnpm build` with `NODE_ENV=production`. The "Code Quality" job runs on Node 20. It runs the Biome check, the TypeScript check, the node:test suite and the Vitest suite, in that order. Its last step prints the result of `pnpm audit --audit-level moderate` in the job log. [Code Quality](code-quality.md) lists the commands.

### CodeQL

The analysis covers JavaScript and TypeScript with the `security-and-quality` query suite. Findings appear in the repository under Security › Code scanning.

### Code metrics

The job writes the number of TypeScript files under `src/` and their total line count to the run summary.

### Container image

The workflow builds the `Dockerfile` for `linux/amd64` and publishes `ghcr.io/datagems-eosc/dg-app-ui`.

| Event | Image tag |
| --- | --- |
| Push to `main` | `latest` |
| Push to `develop` | `develop` |
| Git tag such as `v1.2.0` | the same tag |

Each image carries the number, title and link of the pull request associated with the commit as OCI labels. [Deployment](deployment.md) describes how to run the image.

## Documentation publishing

`deploy-docs-on-demand.yml` builds the `docs/` folder with MkDocs and the Material theme. It publishes the result with `mike` to the `gh-pages` branch under the version given as input, points the `latest` alias at that version and makes `latest` the default. Start it with the release version, for example `v1.2.0`. The version selector in the site header lists the published versions.

## Local hooks

Running `pnpm install` sets up [Husky](https://typicode.github.io/husky/) hooks.

The `pre-commit` hook runs four steps and stops the commit at the first failure:

1. lint-staged, which runs `biome check --write` on staged `js`, `jsx`, `ts`, `tsx` and `json` files;
2. the Biome check of the whole project;
3. the TypeScript check;
4. the node:test suite.

The `commit-msg` hook runs commitlint. A commit message starts with a task reference in the form `DG-<number> | <subject>`, with a subject of at least three characters.

The hook files are in [`.husky/`](https://github.com/datagems-eosc/dg-app-ui/tree/main/.husky). The lint-staged and commitlint settings are in [`.lintstagedrc.json`](https://github.com/datagems-eosc/dg-app-ui/blob/main/.lintstagedrc.json) and [`commitlint.config.js`](https://github.com/datagems-eosc/dg-app-ui/blob/main/commitlint.config.js).
