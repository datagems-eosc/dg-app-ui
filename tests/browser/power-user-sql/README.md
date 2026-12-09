# Expert mode browser tests

Run `pnpm test:browser:power-user-sql` to verify editing, binding and running the SQL behind a Chat answer. The tests use the app locally with an intercepted session, Gateway and synthetic datasets. Requests outside the local app and the fixture Gateway origin fail the run.

The tests cover SQL editing and keyboard shortcuts, table autocomplete, permission changes, binding an earlier answer to the current dataset selection, Gateway errors, preview sizes, CSV download and desktop and narrow layouts. They assert the IDs sent for execution and fail if a properties request asks for `contentUrl`.

The command starts a local server by default and writes screenshots, the downloaded CSV and `results.json` to a temporary directory. It exits with an error when a check fails.

| Variable | Effect |
|---|---|
| `DG_BROWSER_PORT` | Local server port. Defaults to `3318`. |
| `DG_BROWSER_BASE_URL` | Loopback URL of an already running local app. |
| `DG_BROWSER_EXECUTABLE` | Optional path to an installed browser executable. |
| `DG_BROWSER_OUT` | Optional output directory. |
