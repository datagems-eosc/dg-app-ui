# Logging

The UI writes logs in two places: the browser's developer console, for what happens in the page, and the container's standard output, for the server.

## Browser

Most of the UI runs in the browser. It logs with [pino](https://getpino.io/) through `src/lib/logger.ts`, at level `info` in a production build and `debug` otherwise. Entries appear in the developer console as objects.

Calls to the Gateway are logged by a child logger with `module: "API"`:

- A request entry and a response entry carry the operation name, the endpoint, identifiers and counts. They carry no request body and no text the user typed.
- A failed request is logged as an error entry with the operation, the HTTP status, the Gateway error code, the service and status of the original cause, and the `correlationId`. The entry holds a constant label in place of the message text.

The same `correlationId` is shown to the user as "Reference" in the "Error details" dialog. [Error Messages](error-messages.md#error-details) describes the dialog.

## Server

The Next.js server writes sign-in session events to standard output and standard error, as lines that start with `[INFO]` or `[ERROR]`. They cover the refresh of an expired access token, its result, and session errors. No token value is logged.

`GET /healthz` answers `200` with `status`, `timestamp` and `uptime` for health checks. See [Deployment](deployment.md).

## Platform logging

The logging service of the DataGEMS platform is described in the [DataGEMS logging documentation](https://datagems-eosc.github.io/dg-logging/).
