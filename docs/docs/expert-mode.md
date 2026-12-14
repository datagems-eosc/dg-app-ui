# Answer data panel and Expert mode

Every Chat answer with a result table or SQL shows one data panel. Its views come in a fixed order, and only those that apply appear:

- **Table** (or **Value** when one row has one value): every returned column in returned order, fixed height with the header kept on top, a readable label with the original column name under it. ISO dates are shown in UTC ("1 Jul 2020"), a temperature whose column name gives its unit (`celsius`, `degc`, `kelvin`) gets the unit and one decimal place, and whole numbers are grouped by thousands.
- **Chart**: only when one column is recognised as a date or time and at least one column is numeric, with at least two rows of distinct readable times. A column is a date or time when all its values are strict ISO times, or when it is named `time`, `timestamp`, `date` or `day` and has a readable value; with several such columns the one so named wins, and with several so named none is used. Number-like text with leading zeros (`00123`) or more than 15 digits stays text. **Show** picks up to five numeric columns to draw together, each in a fixed colour; one axis only, in °C when every drawn column is a °C temperature (K when every one is in kelvin), plain numbers otherwise. Long daily series label fewer months so the labels fit.
- **SQL**: when the answer has SQL. Everyone can read and copy it; users with power-search access edit and run it (below). The service sends SQL on one line; it is shown, copied and edited tidied (`src/lib/powerSearch/formatSql.ts`: each main clause on its own line, one selected column per line, `AND`/`OR` of `WHERE`, `ON` and `HAVING` on their own lines, subqueries and `WITH` bodies indented on their own lines, other brackets kept on one line, quotes and comments unchanged; the original is shown if tidying would change the query). It is coloured in both views (PostgreSQL mode with reserved words only, so column names such as `day` stay plain), and once the table lists load, the tables it reads are marked: blue when matched to a selected dataset, amber when not (names a `WITH` clause defines are not marked). Picked column names that are SQL keywords are quoted. **Edit query** and **Copy** sit in the panel's top row.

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

The SQL opens in a code editor (`src/components/ui/SqlEditor.tsx`, CodeMirror 6 with SQL highlighting, undo and bracket matching). Its code loads when the SQL view opens (read only there) and edits after **Edit query**; until it loads the SQL shows as plain text. Tab leaves the editor rather than indenting, Ctrl+Enter (Cmd+Enter on macOS) runs the query when **Run query** is enabled, and **Reset to original**, at the top right of the editor while the SQL is edited, puts the generated SQL back. Switching to another view of the panel and back keeps edits, table choices and the latest result.

A collapsed **How to edit** section under the editor replaces the former Insert table button. Its summary line names the two shortcuts (`@` picks a table, `.` picks a column); opened, it lists tables, columns, changing a marked name, Run, the supported SQL and Reset. Whether it is open is remembered per browser (`localStorage`, `dg.sqlEditingHelp.open`). Typing `@` anywhere other than after `FROM` or `JOIN` shows "Tables go after FROM or JOIN." at the cursor.

## Columns and marked names

The table lists come with each table's columns: the properties call asks for `recordSets.fields.name` and `recordSets.fields.sources`, and each field is attached to the file object its `sources` name (a CSV record set's own name is a generated ID). Columns are unknown, not empty, when the profile has none for a table.

- Typing a table name or its alias and `.` (`m.` for `FROM meteo_tmin AS m`) lists that table's columns; typing filters them.
- In the editor, columns of matched tables are underlined. Clicking a marked table or column, or `Ctrl`+`Space` or `F2` with the cursor on it, opens a searchable list: tables of the selected datasets for a table (those having every column the SQL uses through it first, the others marked with what they lack), the table's columns for a column. The choice replaces the name; a table choice also binds it.
- Column use is read from the SQL (`src/lib/powerSearch/sqlColumns.ts`): `alias.column` and `table.column`, plus unprefixed names only when the query has a single table. Letter case is ignored unless quoted.

## Binding tables

Type `@` where a table name belongs after `FROM` or `JOIN`. Keep typing to filter the tables in the current Chat selection. The list shows the dataset under each table name. Use the arrow keys and Enter, or tap a table to insert it. Escape closes the list and Tab leaves the editor.

The editor shows the table name and keeps the selected dataset and file behind it. If that dataset leaves the current selection, choose the table again before running. When joining two tables with the same name, give each one a SQL alias.

The query service needs every table as a `{{argN}}` placeholder bound to a dataset and file object. The panel lists the tables the SQL reads and binds them to the datasets currently selected in Chat, including for earlier answers.

- after the table lists for all datasets load, a name with exactly one matching CSV file or database table is bound automatically. The table and its dataset are shown before running, and you can choose a different source;
- if a dataset’s table list cannot be loaded, choose a source explicitly from the available tables;
- when every table is bound on opening, the panel shows one "Reads from" line next to Run (the same line the read-only SQL view shows); **Change** opens the choices. A choice made in the form keeps the form open until **Done** or the next edit, so the choice stays in view. Each entry stays on one line, long file names are cut in the middle (full name on hover and for screen readers), and a table chosen for a different SQL name shows both (`rain → tmean · Era5land`). Until every table is bound, the text next to Run names the table still to choose or add;
- the form says once why it asks ("The SQL names tables but not the dataset they come from") and each row gives its reason: the datasets holding the same name (same-named datasets told apart by a short ID), a close match ("Did you mean …", only when that table has the used columns), tables that didn't load, or a table outside the selection with **Find datasets**;
- when the SQL uses columns of a table, the picker lists only tables having all of them, plus tables whose columns are unknown; **Show all tables** lists the rest with what they lack. With none fitting, the row says no selected dataset has a table with those columns. A chosen table missing columns gets a warning (in its row and its "Reads from" entry) but Run stays on, since profiles can be incomplete;
- names a `WITH` clause defines are the query's own and are not bound; a `public.` prefix is ignored;
- a database table needs exactly one parent database connection, sent as `databaseConnectionId`.

Quoted table names must match the source’s capitalization. Unquoted names are compared without regard to case.

## Running

**Run query** sends `POST /search/ad-hoc/evaluate`, then reads a 500-row preview. The run result uses the same data panel (Table and Chart, no SQL); both show those 500 rows, and Download CSV gets the whole result. The preview endpoint (`GET /search/ad-hoc/{id}/preview/{lines}`) only returns the first lines, with no offset or row count, so there is no paging or Load more yet. The panel shows running, no rows, failed preview, refused (403, or 401 with code 101), ended session and failed runs. A run refused with 401 has not started (the Gateway checks and exchanges the token first), so an expired token is renewed and the run sent once more if the session still belongs to the same user; only a 401 after that shows the ended session, and a run never signs the user out. A failure shows only text a service marked for users (the last `visibility: "user"` cause of the common error format, or a validation message in the older format), with the chain of user messages and their references behind the "Show error details" button as described in [Error messages](error-messages.md); anything else gets generic copy, or the hint for a known SQL limit, with the whole reference behind the "Show error details" button. The Gateway's own message over causes that are all `system` ("The request could not be completed because a platform service failed.") gives way to the hint for a known SQL limit, which then keeps the reference behind the button.

## Limits

Run one read-only query: a `SELECT`, or a `WITH` query whose main statement is a `SELECT`. The editor blocks multiple statements, `SELECT INTO`, a nested `WITH` and data-changing statements. It warns before running about `SELECT *` and plain `UNION`, `INTERSECT` or `EXCEPT`, which the query service does not support yet on dev (bracketed `UNION ALL` works); when such a run fails without a reason, the failure names the likely cause. The service and its source credentials control execution and source access. The Gateway applies a 600-second HTTP client timeout in its default configuration. A timeout does not confirm that execution stopped.

## Code

- `src/lib/answerData/`: reading an answer table (columns, time column, chart points), formatting, CSV and chart image, query location from SQL.
- `src/components/ui/chat/answer/`: the data panel, table, chart and column picker, query-location map.
- `src/lib/powerSearch/`: Gateway adapter, table list, SQL binding, CSV parsing.
- `src/components/PowerSearch/`: access hook, SQL view and runner.
- `src/components/ui/SqlEditor.tsx`: the SQL editor; `SqlEditor.testStub.tsx` stands in for it in jsdom tests, which cannot edit CodeMirror.
- `tests/browser/power-user-sql/`: browser tests with a synthetic session and Gateway.
