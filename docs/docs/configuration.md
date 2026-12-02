# Configuration

The UI needs the public address of the application, a DataGEMS Gateway and a
Keycloak realm. Configure each deployment explicitly: the bundled defaults point
to local development and the DataGEMS development services, not production.
See [Deployment](deployment.md) for image selection and rollout checks.

## When settings take effect

| Setting | When it takes effect |
| --- | --- |
| `NEXT_PUBLIC_BASE_PATH` for Next.js routing | During the image build. Changing a container variable cannot move a prebuilt app to another path. |
| Public service URLs and server authentication settings | When the container starts. Restart or roll out the container after changing them. |
| Feature-flag defaults | Compiled into the image; changing the defaults requires a new build. |
| Feature-flag overrides | Stored in the current browser; they do not configure other users' browsers. |

At startup, [`env.sh`](https://github.com/datagems-eosc/dg-app-ui/blob/develop/env.sh)
loads `env.defaults.sh`, then the first available file among `.env.${NODE_ENV}`,
`.env.local` and `.env`. Those files are sourced as shell code and can replace
values already supplied to the process. Use trusted configuration files only.
The script writes public values to `public/__env.js`, which the browser loads as
`window.__env`.

Both `PUBLIC_<KEY>` and `NEXT_PUBLIC_<KEY>` can supply a public setting. The
`PUBLIC_` value wins when both exist. The startup defaults already define several
`PUBLIC_` values, so setting only their `NEXT_PUBLIC_` equivalents can leave the
default in effect. Prefer the `PUBLIC_` names for runtime settings. Authentication
also reads `NEXT_PUBLIC_APP_BASE_URL` and `NEXT_PUBLIC_BASE_PATH` directly; keep
these consistent with their `PUBLIC_` counterparts if supplying both or loading
settings from a sourced `.env` file.

Every value with either public prefix is exposed to the browser. Do not use these
prefixes for passwords, client secrets, session secrets or access tokens.

## Runtime configuration

Supply these values to the container environment before startup. The source of
the bundled defaults is
[`env.defaults.sh`](https://github.com/datagems-eosc/dg-app-ui/blob/develop/env.defaults.sh).

| Variable | Purpose and default |
| --- | --- |
| `PUBLIC_APP_BASE_URL` | Public origin of the UI, for example `https://ui.example.org`, without a trailing slash or base path. Default: `http://localhost:3000`. |
| `PUBLIC_DATAGEMS_API_BASE_URL` | Gateway base URL used by the UI. Default: `https://datagems-dev.scayle.es`. Use the Gateway's external base URL, not a component's direct endpoint. |
| `PUBLIC_AAI_ACCOUNT_URL` | Keycloak account-management URL. Default: the development realm's account page. Set it for the same realm used to sign in. |
| `PUBLIC_DEPLOYMENT_ENV` | Selects feature-flag defaults: `playground`, `staging` or `production`. The container defaults to `playground`. Unknown values normalize to `production`; set a recognized value explicitly. |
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
`NEXTAUTH_SECRET` separately through the operator's secret-management mechanism;
this example is not a complete authentication configuration without it.

## Authentication (AAI)

Sign-in is handled by the UI's NextAuth route using Keycloak and PKCE. The current
client configuration uses `token_endpoint_auth_method: none`. Register the UI's
callback URL in the appropriate Keycloak public client:

```text
<app-origin><base-path>/api/auth/callback/keycloak
```

For the example above, that is
`https://ui.example.org/api/auth/callback/keycloak`. The route requests the scopes
`openid dg-app-api offline_access`. The realm and client must support the
DataGEMS authentication setup; see the
[DataGEMS AAI documentation](https://datagems-eosc.github.io/dg-aai/).

| Server variable | Purpose and requirement |
| --- | --- |
| `KEYCLOAK_ISSUER` | Realm issuer URL. Defaults to the development realm; set explicitly for the target environment. |
| `KEYCLOAK_CLIENT_ID` | Registered client ID. Default: `dg-app-ui`. |
| `KEYCLOAK_CLIENT_SECRET` | Defaults to empty for the current PKCE public-client configuration. Supplying a secret does not change the configured authentication method. |
| `NEXTAUTH_URL` | Externally reachable UI URL including any base path. If absent, the route constructs it from `NEXT_PUBLIC_APP_BASE_URL` and `NEXT_PUBLIC_BASE_PATH`. Set explicitly and consistently behind a proxy. |
| `NEXTAUTH_SECRET` | Required deployment secret for NextAuth. Keep it stable across replicas and restarts. |
| `NODE_ENV` | The published container sets `production`. This is independent of `PUBLIC_DEPLOYMENT_ENV`, which selects feature-flag defaults. |

The authentication implementation is in the
[NextAuth route](https://github.com/datagems-eosc/dg-app-ui/blob/develop/src/app/api/auth/%5B...nextauth%5D/route.ts).

## Secrets

Provide secret values through the deployment operator's protected configuration
mechanism. Do not commit them, bake them into images, include them in public
configuration or print them during verification. Treat any configured client
secret as sensitive even though the current public client uses an empty value.

## Feature flags

[`src/config/featureFlags.ts`](https://github.com/datagems-eosc/dg-app-ui/blob/develop/src/config/featureFlags.ts)
defines the flag IDs, labels, environment defaults and optional pinned dataset
defaults. It is the reference for the flags included in each version.

The `/feature-flags` page allows browser-local overrides. They are stored under
`datagemsFeatureFlags` and `datagemsDatasetOverrides` in localStorage. Reset the
overrides when checking deployment defaults; changing the server's environment
does not clear a browser's saved choices.

Flags control UI rollout, not authorization. Gateway permissions remain
authoritative for access and operations. A dataset override does not grant access
to that dataset.

## Optional integration settings

| Public variable | Use and fallback |
| --- | --- |
| `PUBLIC_USER_GROUPS_ENDPOINT` | User-group lookup path. Fallback: `/user/group/query`. |
| `PUBLIC_RCAI_BACKEND_URL` | HTTP address for flows using the RCAI client. Fallback: `http://localhost:8000`. |
| `PUBLIC_RCAI_BACKEND_WEBSOCKET_URL` | WebSocket address for flows using the RCAI client. Fallback: `ws://localhost:8000`. |

Set RCAI addresses only for deployments that use those flows. Localhost fallbacks
do not establish that an RCAI service is available to a deployed browser.
