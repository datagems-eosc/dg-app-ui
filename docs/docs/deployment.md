# Deployment

The DataGEMS UI is a Next.js application delivered as a container image. Platform
operators select its version and configuration through the deployment repository
for the target environment. This page describes the component's requirements and
verification steps; environment-specific access and rollout commands belong in
the operator's runbook.

## Docker

The image is published at `ghcr.io/datagems-eosc/dg-app-ui` by the
[image workflow](https://github.com/datagems-eosc/dg-app-ui/blob/develop/.github/workflows/docker-publish.yml).

| Tag | Meaning |
| --- | --- |
| `vX.Y.Z` | Image built for the corresponding Git release tag. Select a verified release version for a controlled rollout. |
| `develop` | Moving tag rebuilt from the `develop` branch. |
| `latest` | Moving tag rebuilt from `main`; it is not a pinned release version. |

The current workflow builds `linux/amd64` images. The
[Dockerfile](https://github.com/datagems-eosc/dg-app-ui/blob/develop/Dockerfile)
runs the standalone Next.js server as the non-root `nextjs` user, listens on port
`3000`, and generates `public/__env.js` before starting the server. Its container
health check calls `GET /healthz`.

Published images use the root path because the workflow supplies no base-path
build argument. A custom subpath requires an image built with
`NEXT_PUBLIC_BASE_PATH` set to that path, plus matching runtime and authentication
configuration. Setting a runtime variable alone cannot relocate an existing
build.

## Configuration

See [Configuration](configuration.md) for variable names, defaults, precedence,
secret handling and feature flags. Before rollout, confirm:

- The public UI origin, Gateway URL and account-management URL identify the
  intended environment.
- The Keycloak issuer and client are configured, and the callback URL matches
  the public UI address and any base path.
- `NEXTAUTH_SECRET` is supplied through protected configuration and is consistent
  across replicas.
- `PUBLIC_DEPLOYMENT_ENV` selects the intended feature-flag defaults.
- The reverse proxy routes the public UI address to port `3000` and preserves
  the externally visible scheme and host needed for sign-in.

Changing runtime configuration requires a container restart or rollout. Changing
the built base path or compiled feature-flag defaults requires a new image.

## Dependencies

- **DataGEMS Gateway:** the UI uses it for dataset discovery, metadata and
  supported platform operations. Configure the Gateway base URL and verify it is
  reachable from the clients that use the UI.
- **DataGEMS AAI / Keycloak:** the configured realm and registered public client
  provide sign-in. The UI server needs access to the issuer's authentication
  endpoints, and the browser must be able to follow the sign-in redirects.
- **RCAI services, when enabled:** flows using the RCAI client need their HTTP
  and WebSocket addresses. They are separate from the Gateway configuration.

Starting the UI container does not start these services. A successful UI health
check does not verify their availability or a user's permissions.

## Rollout and verification

1. Select the intended release image and check its release notes for dependency
   or configuration changes. Record the previous image and configuration for
   recovery.
2. Update the image reference in the target environment's deployment repository.
   Keep environment configuration and secrets under the operator's established
   management process.
3. Have the authorized platform operator apply that repository's rollout
   procedure. Changing application source or publishing an image alone does not
   update a running deployment.
4. Verify the container health check and the externally routed `/healthz`
   endpoint, accounting for any configured base path. Confirm the UI loads and
   its runtime configuration names the intended environment, without exposing
   secret values.
5. Sign in, open an accessible dataset and exercise a Gateway-backed action
   appropriate to the release. Check sign-out and inspect failures through the
   operator's logging process. A health response alone is not this functional
   check.

## Recovery

If the UI rollout fails, restore the previous image reference and compatible
configuration in the deployment repository, then use the same approved rollout
procedure. Repeat the health and sign-in checks. Reverting the UI image does not
revert changes or operations in the Gateway and other services; coordinate any
cross-component rollback with their owners.

## Publishing this documentation

Documentation publication is separate from application deployment. The
[Deploy Docs (On-Demand) workflow](https://github.com/datagems-eosc/dg-app-ui/blob/develop/.github/workflows/deploy-docs-on-demand.yml)
is started manually with a documentation version. It builds the selected source
revision with MkDocs, publishes through `mike` to `gh-pages`, and updates the
`latest` documentation alias and default version. Merging documentation changes
does not run this workflow automatically.
