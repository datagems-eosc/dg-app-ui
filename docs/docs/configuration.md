# Configuration

The UI needs the public address of the application, a DataGEMS Gateway and a
Keycloak realm. Each deployment supplies the Gateway, Keycloak and account URLs.
The bundled defaults set the application address to `http://localhost:3000`, an
empty base path and the `playground` flag set.
See [Deployment](deployment.md) for image selection and rollout checks.

## When settings take effect

| Setting | When it takes effect |
| --- | --- |
| `NEXT_PUBLIC_BASE_PATH` for Next.js routing | During the image build. Changing a container variable cannot move a prebuilt app to another path. |
| Public service URLs and server authentication settings | When the container starts. Restart or roll out the container after changing them. |
| Feature-flag defaults | Compiled into the image. Changing the defaults requires a new build. |
| Feature-flag overrides | Stored in one browser. They do not configure other users' browsers. |

At startup, [`env.sh`](https://github.com/datagems-eosc/dg-app-ui/blob/main/env.sh)
loads `env.defaults.sh`, then the first available file among `.env.${NODE_ENV}`,
`.env.local` and `.env`. Those files are sourced as shell code and can replace
values already supplied to the process. Use trusted configuration files only.
The script writes public values to `public/__env.js`, which the browser loads as
`window.__env`.

Both `PUBLIC_<KEY>` and `NEXT_PUBLIC_<KEY>` can supply a public setting, and the
`PUBLIC_` value takes precedence. Use the `PUBLIC_` names for runtime settings:
the startup defaults define `PUBLIC_APP_BASE_URL`, `PUBLIC_BASE_PATH` and
`PUBLIC_DEPLOYMENT_ENV`. Authentication also reads `NEXT_PUBLIC_APP_BASE_URL` and
`NEXT_PUBLIC_BASE_PATH` directly. Keep these consistent with their `PUBLIC_`
counterparts when supplying both or loading settings from a sourced `.env` file.

Every value with either public prefix is exposed to the browser. Do not use these
prefixes for passwords, client secrets, session secrets or access tokens.

## Runtime configuration

Supply these values to the container environment before startup. The source of
the bundled defaults is
[`env.defaults.sh`](https://github.com/datagems-eosc/dg-app-ui/blob/main/env.defaults.sh).

| Variable | Purpose and default |
| --- | --- |
| `PUBLIC_APP_BASE_URL` | Public origin of the UI, for example `https://ui.example.org`, without a trailing slash or base path. Default: `http://localhost:3000`. |
| `PUBLIC_DATAGEMS_API_BASE_URL` | Required for Gateway requests. Set it to the external Gateway base URL for this environment. The UI appends `/gw/api`. |
| `PUBLIC_AAI_ACCOUNT_URL` | Keycloak account-management URL for the sign-in realm. The **Open account settings** button in Personal settings opens it and is disabled when the value is empty. |
| `PUBLIC_DEPLOYMENT_ENV` | Selects feature-flag defaults: `playground`, `staging` or `production`. The container defaults to `playground`. Unknown values normalize to `production`. Set a recognized value explicitly. |
| `PUBLIC_BASE_PATH` | Runtime base path, empty for root deployments. For a custom subpath, it must agree with the image's build-time `NEXT_PUBLIC_BASE_PATH` and the authentication settings. |
| `NEXT_PUBLIC_APP_BASE_URL` | Also read directly by the authentication route. Startup derives it from `PUBLIC_APP_BASE_URL` when it is unset. If set explicitly, use the same origin. |
| `NEXT_PUBLIC_BASE_PATH` | Also read directly by authentication. Startup derives it from `PUBLIC_BASE_PATH` when unset. Keep it identical to the path used to build the image. |

For example, the non-secret runtime values for a root-path deployment could be:

```dotenv
PUBLIC_APP_BASE_URL=https://ui.example.org
NEXT_PUBLIC_APP_BASE_URL=https://ui.example.org
PUBLIC_DATAGEMS_API_BASE_URL=https://gateway.example.org
PUBLIC_AAI_ACCOUNT_URL=https://identity.example.org/realms/datagems/account/
PUBLIC_DEPLOYMENT_ENV=production
PUBLIC_BASE_PATH=
NEXT_PUBLIC_BASE_PATH=
KEYCLOAK_ISSUER=https://identity.example.org/realms/datagems
KEYCLOAK_CLIENT_ID=dg-app-ui
NEXTAUTH_URL=https://ui.example.org
```

Replace the example hosts with the deployment's addresses. Supply
`NEXTAUTH_SECRET` separately through the operator's secret-management mechanism.
The example is not a complete authentication configuration without it.

The build reads the version from `package.json` and exposes it as
`NEXT_PUBLIC_APP_VERSION`. The UI shows it as `v<version>` in the bottom-right
corner of every page.

## Authentication (AAI)

Sign-in is handled by the UI's NextAuth route using Keycloak and PKCE. The
client uses `token_endpoint_auth_method: none`. Register the UI's callback URL in
the appropriate Keycloak public client:

```text
<app-origin><base-path>/api/auth/callback/keycloak
```

For the example above, that is
`https://ui.example.org/api/auth/callback/keycloak`. The route requests the scopes
`openid dg-app-api offline_access`. The realm and client must support the
DataGEMS authentication setup. See the
[DataGEMS AAI documentation](https://datagems-eosc.github.io/dg-aai/).

| Server variable | Purpose and requirement |
| --- | --- |
| `KEYCLOAK_ISSUER` | Realm issuer URL for sign-in and token requests. Required for authentication. When it is not a valid `http` or `https` URL, the authentication routes answer 503. |
| `KEYCLOAK_CLIENT_ID` | Registered client ID. Default: `dg-app-ui`. |
| `KEYCLOAK_CLIENT_SECRET` | Defaults to empty, as the client is a PKCE public client. Supplying a secret does not change the configured authentication method. |
| `NEXTAUTH_URL` | Externally reachable UI URL including any base path. If absent, the route constructs it from `NEXT_PUBLIC_APP_BASE_URL` and `NEXT_PUBLIC_BASE_PATH`. Set it explicitly and consistently behind a proxy. |
| `NEXTAUTH_SECRET` | Required deployment secret for NextAuth. Keep it stable across replicas and restarts. |
| `NODE_ENV` | The published container sets `production`. This is independent of `PUBLIC_DEPLOYMENT_ENV`, which selects feature-flag defaults. |

The authentication implementation is in the
[NextAuth route](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/app/api/auth/%5B...nextauth%5D/route.ts).
[Gateway and AAI](interfaces.md#authentication-aai) describes the sign-in flow.

## Secrets

Provide secret values through the deployment operator's protected configuration
mechanism. Do not commit them, bake them into images, include them in public
configuration or print them during verification. Treat any configured client
secret as sensitive.

## Feature flags

[`src/config/featureFlags.ts`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/config/featureFlags.ts)
defines the flag IDs, labels, defaults per deployment type and the dataset IDs
of the pinned-dataset flags. Each flag has the same default in `playground`,
`staging` and `production`:

| Flag ID | Label | What it turns on | Default |
| --- | --- | --- | --- |
| `datasetRecommendation` | Dataset recommendation | The dataset proposal in Chat answers | on |
| `questionRecommendation` | Question recommendation | Suggested next questions under the latest Chat answer | on |
| `expertMode` | Expert mode | SQL editing in the [answer data panel](expert-mode.md#who-can-edit) | on |
| `datasetPackage` | Dataset packaging | The package carousel on the Datasets page | off |
| `useCaseWeather` | Use case – Weather | The Weather space: menu entry, Home card and pages | on |
| `useCaseMath` | Use case – Math | The Math space: menu entry, Home card and pages | on |
| `useCaseLifelongLearning` | Use case – Lifelong learning | The Lifelong Learning space: menu entry, Home card and page | on |
| `useCaseLanguage` | Use case – Language | The Language space: menu entry, Home card and pages | on |
| `datasetOnboarding` | Dataset onboarding | The **Onboard Dataset** button and the onboarding form | on |
| `datasetOnboardingMonitoring` | Dataset onboarding – managed process | Starting the managed onboarding process from the form | on |
| `datasetMetadataEdit` | Dataset metadata editing | Editing the metadata of an existing dataset | off |
| `datasetGroupAccess` | Dataset group access | Managing group roles on a dataset from the dataset page | on |
| `notification` | Notification | The Notifications tab in Settings | off |
| `pinnedDatasetWeather` | Use case – Weather - Dataset ID | Weather chat asks about one pinned dataset | off |
| `pinnedDatasetLanguage` | Use case – Language - Dataset ID | Language questions use one pinned dataset | off |

A new submission to dataset onboarding needs both `datasetOnboarding` and
`datasetOnboardingMonitoring`. A page whose flag is off redirects to Home. The
dataset IDs of the pinned-dataset flags are set per deployment type in the source
file.

The `/feature-flags` page lists the flags with their value in the browser
that opens it. Each row can be edited, and the pinned-dataset rows also take a dataset
ID. The choices are stored in that browser's localStorage under
`datagemsFeatureFlags` and `datagemsDatasetOverrides`. To return a browser to the
deployment defaults, remove those two keys. Changing the server's environment
does not clear a browser's saved choices.

Flags control UI rollout, not authorization. Gateway permissions remain
authoritative for access and operations. A dataset override does not grant access
to that dataset.

## Local container run

[`.env.example`](https://github.com/datagems-eosc/dg-app-ui/blob/main/.env.example)
is the template for a local `.env` file. `docker-compose.yml` reads `.env`, builds
the image from the source and publishes it on host port `3000`, or on
`FRONTEND_PORT` when set. The compose file stops with a message when
`KEYCLOAK_ISSUER`, `NEXT_PUBLIC_APP_BASE_URL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`
or the Gateway URL (`PUBLIC_DATAGEMS_API_BASE_URL` or
`NEXT_PUBLIC_DATAGEMS_API_BASE_URL`) is not set.
