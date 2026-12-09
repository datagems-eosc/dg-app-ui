# Expert mode: running an answer's SQL

Expert mode lets a power user see the SQL behind a Chat answer, edit it, bind its tables to dataset files and run it as an ad-hoc query. The run and its result stay in the answer's SQL panel; the conversation is not changed.

## Who sees it

The `expertMode` feature flag must be on. Within it, the Expert mode switch and the SQL panel show only to a user with the `PowerSearchDataset` permission:

- globally, read from `GET /principal/me?f=permissions` (a global administrator), or
- on every dataset currently selected in Chat, read from `GET /dataset/{id}?f=id&f=permissions.powerSearchDataset` (a `dg_ds-power-search` context grant).

Anything not read as granted hides it, including a failed read. The switch itself is only a display preference stored in the browser; it never grants access. The Gateway checks the permission again on every run.

Access is read again when the selection changes and after the Gateway refuses a run. While it is read again an open panel keeps the edited SQL with Run off; if access is lost the panel says so and offers **Check again**. Without a global grant and with no dataset selected there is nothing to check, so the switch stays hidden.

## Editing

The SQL opens in a code editor (`src/components/ui/SqlEditor.tsx`, CodeMirror 6 with SQL highlighting, undo and bracket matching). Its code loads only when a panel opens; until then the SQL shows as plain text. Tab leaves the editor rather than indenting, Ctrl+Enter (Cmd+Enter on macOS) runs the query when **Run query** is enabled, and **Reset to original** puts the generated SQL back. Closing and reopening the SQL panel preserves edits, table choices and the latest result.

## Binding tables

Type `@` where a table name belongs after `FROM` or `JOIN`. Keep typing to filter the tables in the current Chat selection. The list shows the dataset under each table name. Use the arrow keys and Enter, or tap a table to insert it. Escape closes the list and Tab leaves the editor.

The editor shows the table name and keeps the selected dataset and file behind it. If that dataset leaves the current selection, choose the table again before running. When joining two tables with the same name, give each one a SQL alias.

The query service needs every table as a `{{argN}}` placeholder bound to a dataset and file object. The panel lists the tables the SQL reads and binds them to the datasets currently selected in Chat, including for earlier answers.

- after the table lists for all datasets load, a name with exactly one matching CSV file or database table is bound automatically. The table and its dataset are shown before running, and you can choose a different source;
- if a dataset’s table list cannot be loaded, choose a source explicitly from the available tables;
- when several tables match, choose one. If the table is missing, add its dataset to the Chat selection or choose another available table;
- a database table needs exactly one parent database connection, sent as `databaseConnectionId`.

Quoted table names must match the source’s capitalization. Unquoted names are compared without regard to case.

## Running

**Run query** sends `POST /search/ad-hoc/evaluate`, then reads a 50-row preview and offers the whole result as CSV. The panel shows running, no rows, failed preview, refused (403, or 401 with code 101), ended session (any other 401) and failed runs. A failure shows only text a service marked for users (the last `visibility: "user"` cause of the common error format, or a validation message in the older format) and the first 8 characters of its reference; anything else gets generic copy.

## Limits

Run one `SELECT` on CSV files and database tables. The editor blocks statements that clearly fall outside this scope, including multiple statements, `WITH` and `SELECT INTO`. It warns about more complex reads such as subqueries and `UNION`, which the service may reject depending on the sources. The service and its source credentials control execution and source access. The Gateway applies a 600-second HTTP client timeout in its default configuration. A timeout does not confirm that execution stopped.

## Code

- `src/lib/powerSearch/`: Gateway adapter, table list, SQL binding, CSV parsing.
- `src/components/PowerSearch/`: access hook, SQL panel and runner.
- `src/components/ui/SqlEditor.tsx`: the SQL editor; `SqlEditor.testStub.tsx` stands in for it in jsdom tests, which cannot edit CodeMirror.
- `tests/browser/power-user-sql/`: browser tests with a synthetic session and Gateway.
