# Expert mode browser tests

Run `pnpm test:browser:power-user-sql` to verify editing, binding and running the SQL behind a Chat answer. The tests use the app locally with an intercepted session, Gateway and synthetic datasets. Requests outside the local app and the fixture Gateway origin fail the run.

The tests cover editing, undo, keyboard navigation, table autocomplete, CSV download, wide previews, touch interaction at 390px, and the answer views and downloads at 320px. Run them with Playwright's installed Chromium or set `DG_BROWSER_EXECUTABLE` to an existing Chromium executable.

The command starts a local server by default and writes screenshots, the downloaded CSV and `results.json` to a temporary directory. It exits with an error when a check fails.

| Variable | Effect |
|---|---|
| `DG_BROWSER_PORT` | Local server port. Defaults to `3318`. |
| `DG_BROWSER_BASE_URL` | Loopback URL of an already running local app. |
| `DG_BROWSER_EXECUTABLE` | Optional path to an installed browser executable. |
| `DG_BROWSER_HEADED` | Set to `1` to show Chromium. |
| `DG_BROWSER_OUT` | Optional output directory. |
