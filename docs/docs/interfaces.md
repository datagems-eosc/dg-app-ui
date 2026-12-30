# Gateway and AAI

The UI exposes no API of its own. It consumes two interfaces: the REST API of the DataGEMS Gateway and the OpenID Connect endpoints of the DataGEMS AAI. The Gateway's request and response models are published on its [OpenAPI page](https://datagems-eosc.github.io/dg-app-api/latest/openapi/). The AAI is described in the [DataGEMS AAI documentation](https://datagems-eosc.github.io/dg-aai/).

## Gateway

The browser sends every Gateway request to `<PUBLIC_DATAGEMS_API_BASE_URL>/gw/api`.

- Requests carry the user's access token in `Authorization: Bearer <access token>` and in an `oauth2` header.
- Request bodies are JSON, except file uploads, which are multipart form data.
- Requests also send `Cache-Control: no-cache, no-store, must-revalidate`.
- Field selection uses repeated `f=` query parameters, for example `?f=id&f=name`.
- Every call goes through `useApi` in `src/hooks/useApi.ts` and the adapters in `src/lib/*/gateway.ts` and `src/lib/userProfile.ts`.

The tables list the endpoints the UI calls with its default feature flags. Paths are relative to `/gw/api`.

### Datasets and files

| Method and path | Used by |
| --- | --- |
| `POST /dataset/query` | Datasets list, search, collections, the Language space |
| `GET /dataset/{id}` | Dataset page, answer data panel, onboarding progress |
| `GET /dataset/{id}/properties` | SQL editing in the answer data panel |
| `GET /storage/download/dataset/{datasetId}/file-object/{fileId}` | File preview and download on the dataset page |
| `GET /vocabulary/license`, `GET /vocabulary/fields-of-science` | Filters, dataset metadata and the onboarding form |

### Search and Chat

| Method and path | Used by |
| --- | --- |
| `POST /search/disambiguate-intent` | The question box on Home |
| `POST /search/cross-dataset` | Smart search on Datasets, dataset search in Chat |
| `POST /search/in-data-explore` | Chat answers |
| `POST /search/recommend` | Suggested next questions in Chat |
| `GET /search/dataset/{id}/recommend` | Recommended datasets on the dataset page |
| `POST /search/ad-hoc/evaluate` | Running an edited query in the answer data panel |
| `GET /search/ad-hoc/{runId}/preview/{lines}` | Rows of a query result |
| `GET /storage/download/ad-hoc-query/{runId}` | **Download CSV** of a query result |
| `POST /pilot/language/linguistic-features` | Questions in the Language space |

### Conversations

| Method and path | Used by |
| --- | --- |
| `POST /conversation/me/query` | Recent chats |
| `POST /conversation/message/me/query` | Messages of a conversation |
| `GET /conversation/{id}` | Opening a conversation and its datasets |
| `POST /conversation/me/persist`, `POST /conversation/me/persist/deep` | Saving and renaming a conversation |
| `POST /conversation/me/patch/dataset` | Datasets selected for a conversation |
| `DELETE /conversation/{id}` | Deleting a conversation |

### Collections and favourites

| Method and path | Used by |
| --- | --- |
| `POST /collection/query` | Collections and use-case collections |
| `POST /collection/persist` | Creating and renaming a collection |
| `DELETE /collection/{id}` | Deleting a collection |
| `POST /collection/{id}/dataset/{datasetId}`, `DELETE` on the same path | Adding and removing a dataset |
| `GET /user/settings/favorites/dataset` | Favourites |
| `POST /user/settings/favorites/dataset/persist`, `DELETE /user/settings/favorites/dataset/{datasetId}` | Adding and removing a favourite |

### Dataset onboarding

| Method and path | Used by |
| --- | --- |
| `GET /storage/upload/allowed-extension` | File types accepted by the form |
| `POST /storage/upload/dataset` | Uploading files |
| `GET /workflow-process/config` | Stages of the onboarding process |
| `POST /workflow-process/onboard` | Starting the onboarding process |
| `GET /workflow-process/{id}` | Progress of the process |

### Users and access

| Method and path | Used by |
| --- | --- |
| `GET /principal/me` | The user's permissions |
| `GET /principal/context-grants/dataset?id={datasetId}` | Group access of a dataset |
| `POST /principal/context-grants/group/{groupId}/dataset/{datasetId}/role/{role}`, `DELETE` on the same path | Granting and removing a group's role on a dataset |
| `POST /user/group/query` | Groups that can be given access |
| `GET /user/profile/me`, `POST /user/profile/me/persist` | Personal settings |
| `GET /user/profile/me/keywords` | Research profile |
| `GET /user/profile/orcid/{id}/summary`, `POST /user/profile/me/orcid/persist`, `DELETE /user/profile/me/orcid` | Linking an ORCID iD |

## Authentication (AAI)

The UI signs users in with the OAuth 2.0 Authorization Code flow and PKCE, as a public client of the realm set in `KEYCLOAK_ISSUER`:

1. NextAuth reads the realm's endpoints from `<issuer>/.well-known/openid-configuration`.
2. The browser is sent to the realm's authorization endpoint with the scopes `openid dg-app-api offline_access` and a PKCE challenge.
3. After sign-in, Keycloak returns the code to `<app-origin><base-path>/api/auth/callback/keycloak`.
4. The UI server exchanges the code and the PKCE verifier for tokens at the token endpoint and sets the NextAuth session cookie.
5. The browser reads the session from `/api/auth/session` and takes the access token from it.
6. Before the access token expires, the server gets a new one with the refresh token at `<issuer>/protocol/openid-connect/token`.

The **Open account settings** button in Personal settings opens the realm's account page at `PUBLIC_AAI_ACCOUNT_URL`. [Security](security.md#session-and-tokens) describes the session, and [Configuration](configuration.md#authentication-aai) lists the settings.

## Errors

Gateway errors follow the error model shared by DataGEMS services:

| Field | Meaning |
| --- | --- |
| `source` | Service that raised the error |
| `code` | Error code of that service |
| `visibility` | `user` when the message is written for users, otherwise `system` |
| `message` | Error text |
| `correlationId` | ID that links the error to the services' logs |
| `causes` | Errors forwarded from other services, the original failure last |

The UI shows a message marked `visibility: "user"` as it is. Any other error gets the UI's own copy, with the `correlationId` offered as a reference. [Error messages](error-messages.md) gives the full rules, and the Gateway lists its codes on its [Status & Error Codes](https://datagems-eosc.github.io/dg-app-api/latest/error-codes/) page.

## Routes served by the UI

| Route | Purpose |
| --- | --- |
| `GET /healthz` | Health check for containers and monitoring. See [Deployment](deployment.md#docker). |
| `/api/auth/*` | NextAuth sign-in, callback, session and sign-out. See [Security](security.md#server-routes). |
| `/__env.js` | Public runtime settings, written when the container starts. See [Configuration](configuration.md#runtime-configuration). |

With a base path, each route sits under it.
