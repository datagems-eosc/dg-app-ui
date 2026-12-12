# Answer data panel and Expert mode

Every Chat answer with a result table or SQL shows one data panel. Its views come in a fixed order, and only those that apply appear:

- **Table** (or **Value** when one row has one value): every returned column in returned order, fixed height with the header kept on top, a readable label with the original column name under it. ISO dates are shown in UTC ("1 Jul 2020"), a temperature whose column name gives its unit (`celsius`, `degc`, `kelvin`) gets the unit and one decimal place, and whole numbers are grouped by thousands.
- **Chart**: only when one column is recognised as a date or time and at least one column is numeric, with at least two rows of distinct readable times. A column is a date or time when all its values are strict ISO times, or when it is named `time`, `timestamp`, `date` or `day` and has a readable value; with several such columns the one so named wins, and with several so named none is used. Number-like text with leading zeros (`00123`) or more than 15 digits stays text. **Show** picks up to five numeric columns to draw together, each in a fixed colour; one axis only, in °C when every drawn column is a °C temperature (K when every one is in kelvin), plain numbers otherwise. Long daily series label fewer months so the labels fit.
- **SQL**: when the answer has SQL. Everyone can read and copy it; users with power-search access edit and run it (below).

The panel's download button follows the view: CSV of the rows as returned in Table, a PNG of the chart as displayed in Chart. When the SQL filters on one coordinate pair, a map with that query location follows the panel (equalities joining two tables' coordinates are not a location). An answer table that can't be read says so instead of disappearing.

Column recognition is temporary and name-based (`src/lib/answerData/columns.ts`); it is replaced by column types from in-dataset discovery when they arrive.

## Who can edit

The `expertMode` feature flag must be on. There is no Expert mode switch: the SQL view offers **Edit query** only to a user with the `PowerSearchDataset` permission:

- globally, read from `GET /principal/me?f=permissions` (a global administrator; admins can edit with any selection), or
- on every dataset currently selected in Chat, read from `GET /dataset/{id}?f=id&f=permissions.powerSearchDataset` (a `dg_ds-power-search` context grant).

Anything not read as granted leaves the SQL read only, with a line saying why. With the flag off, the SQL view shows the SQL and Copy only. The Gateway checks the permission again on every run.

On a phone (below the `sm` breakpoint) the editor opens as a full-height sheet above the chat input with Run kept at its bottom. **Close editor** returns to the answer and keeps the draft; **Continue editing** reopens it.

Access is read again when the selection changes and after the Gateway refuses a run. While it is read again an open editor keeps the edited SQL with Run off; if access is lost the editor says so and offers **Check again**.

## Editing

The SQL opens in a code editor (`src/components/ui/SqlEditor.tsx`, CodeMirror 6 with SQL highlighting, undo and bracket matching). Its code loads only after **Edit query**; until then the SQL shows as plain text. Tab leaves the editor rather than indenting, Ctrl+Enter (Cmd+Enter on macOS) runs the query when **Run query** is enabled, and **Reset to original** puts the generated SQL back. Switching to another view of the panel and back keeps edits, table choices and the latest result. **Insert table** opens the table list at the cursor, as typing `@` does; where no table can go it says where to put the cursor.

## Binding tables

Type `@` where a table name belongs after `FROM` or `JOIN`. Keep typing to filter the tables in the current Chat selection. The list shows the dataset under each table name. Use the arrow keys and Enter, or tap a table to insert it. Escape closes the list and Tab leaves the editor.

The editor shows the table name and keeps the selected dataset and file behind it. If that dataset leaves the current selection, choose the table again before running. When joining two tables with the same name, give each one a SQL alias.

The query service needs every table as a `{{argN}}` placeholder bound to a dataset and file object. The panel lists the tables the SQL reads and binds them to the datasets currently selected in Chat, including for earlier answers.

- after the table lists for all datasets load, a name with exactly one matching CSV file or database table is bound automatically. The table and its dataset are shown before running, and you can choose a different source;
- if a dataset’s table list cannot be loaded, choose a source explicitly from the available tables;
- when every table is bound, the panel shows one "Reads from" line (the same line the read-only SQL view shows); **Change** opens the choices. Until then the text next to Run names the table still to choose or add;
- when several tables match, choose one; same-named datasets are told apart by a short ID. A name a small typo away from one table offers **Use** that table. If the table is missing, the panel says it isn't in the selected datasets and links to **Find datasets**;
- names a `WITH` clause defines are the query's own and are not bound; a `public.` prefix is ignored;
- a database table needs exactly one parent database connection, sent as `databaseConnectionId`.

Quoted table names must match the source’s capitalization. Unquoted names are compared without regard to case.

## Running

**Run query** sends `POST /search/ad-hoc/evaluate`, then reads a 50-row preview. The run result uses the same data panel (Table and Chart, no SQL) and downloads the whole result as CSV. The panel shows running, no rows, failed preview, refused (403, or 401 with code 101), ended session (any other 401) and failed runs. A failure shows only text a service marked for users (the last `visibility: "user"` cause of the common error format, or a validation message in the older format) and the first 8 characters of its reference; anything else gets generic copy.

## Limits

Run one read-only query: a `SELECT`, or a `WITH` query whose main statement is a `SELECT`. The editor blocks multiple statements, `SELECT INTO`, a nested `WITH` and data-changing statements. It warns before running about `SELECT *` and plain `UNION`, `INTERSECT` or `EXCEPT`, which the query service does not support yet on dev (bracketed `UNION ALL` works); when such a run fails without a reason, the failure names the likely cause. The service and its source credentials control execution and source access. The Gateway applies a 600-second HTTP client timeout in its default configuration. A timeout does not confirm that execution stopped.

## Code

- `src/lib/answerData/`: reading an answer table (columns, time column, chart points), formatting, CSV and chart image, query location from SQL.
- `src/components/ui/chat/answer/`: the data panel, table, chart and column picker, query-location map.
- `src/lib/powerSearch/`: Gateway adapter, table list, SQL binding, CSV parsing.
- `src/components/PowerSearch/`: access hook, SQL view and runner.
- `src/components/ui/SqlEditor.tsx`: the SQL editor; `SqlEditor.testStub.tsx` stands in for it in jsdom tests, which cannot edit CodeMirror.
- `tests/browser/power-user-sql/`: browser tests with a synthetic session and Gateway.
