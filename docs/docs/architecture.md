# Architecture

The DataGEMS user interface (UI) is a Next.js application delivered as one container image. It is a browser client of the DataGEMS Gateway, and it signs users in through the DataGEMS AAI (Keycloak).

## Stack

| Library | Role |
| --- | --- |
| Next.js 15, App Router | Routing, rendering, server routes and the standalone server |
| React 19 | Components |
| TypeScript | Language |
| Tailwind CSS v4, Flowbite React | Styling and base components, next to the UI's own primitives in `src/components/ui` |
| NextAuth v4 | Sign-in through Keycloak and the user session |
| MapLibre GL | Maps in Chat answers |
| CodeMirror 6 | SQL editor |
| react-markdown, rehype-sanitize | Markdown rendering |
| react-pdf | PDF previews on the dataset page |
| pino | Logging |

Exact versions are listed in [`package.json`](https://github.com/datagems-eosc/dg-app-ui/blob/main/package.json).

## How the parts fit

1. The Next.js server runs from the standalone build output. It serves the pages, the NextAuth routes under `/api/auth` and the health check at `/healthz`.
2. When the container starts, `env.sh` writes the public settings to `__env.js`. The browser loads this file before the application code and reads the settings from `window.__env`.
3. The user signs in on the Keycloak sign-in page. The NextAuth session holds the tokens, and the server gives the access token to the signed-in browser.
4. The browser calls the Gateway directly at `<PUBLIC_DATAGEMS_API_BASE_URL>/gw/api` and sends the access token as a Bearer token. Every call goes through `useApi` in `src/hooks/useApi.ts` and the adapters in `src/lib`.
5. The Gateway decides each read and write. It returns the data together with the user's permissions, and the UI shows its controls from those permissions.

The UI has no datastore of its own. It keeps per-browser state, such as feature-flag overrides and the datasets selected for Chat, in the browser's storage.

[Gateway and AAI](interfaces.md) lists the endpoints the UI calls. [Security](security.md) describes the session, the tokens and the server routes.

## Application structure

Routes live under `src/app`, grouped by area:

| Area | Routes |
| --- | --- |
| Sign-in | `/`, `/logout` |
| Home | `/dashboard` |
| Datasets | `/browse`, `/datasets/[id]`, `/datasets/add`, `/datasets/onboarding/[processInstanceId]` |
| Chat | `/chat`, `/chat/[conversationId]` |
| Collections | `/collections`, `/collections/favorites`, `/collections/custom/[id]` |
| Use-case spaces | `/use-case/weather`, `/use-case/math`, `/use-case/lifelong-learning`, `/use-case/language` |
| Settings | `/settings` |
| Feature flags | `/feature-flags` |

Feature components live in `src/components/<Feature>/` and shared primitives in `src/components/ui/`. Gateway calls are made in `src/hooks/useApi.ts` and the adapters under `src/lib/`. Route names and feature flags are defined in `src/config/`.

Five React context providers wrap the application, from the outermost: `ErrorProvider`, `UserProvider`, `DatasetProvider`, `CollectionsProvider` and `FeatureFlagsProvider`. They are defined in `src/contexts/`.

Public settings are read at runtime from `window.__env`. Feature flags have defaults per deployment type, compiled into the image, and each browser can override them. A route whose flag is off redirects to Home. Both are described in [Configuration](configuration.md).

## External services

| Service | Used for |
| --- | --- |
| DataGEMS Gateway | Datasets, search, Chat, conversations, collections, favourites, onboarding, profiles and dataset access |
| DataGEMS AAI (Keycloak) | Sign-in, token refresh and the account page |
| OpenStreetMap tile servers | Street map tiles in Chat answer maps |
| Esri World Imagery | Satellite tiles in Chat answer maps |
| unpkg | The pdf.js worker for PDF previews |

The browser loads the map tiles and the pdf.js worker directly from these hosts. The Geist fonts are fetched by `next/font` when the image is built and are served by the UI itself.
