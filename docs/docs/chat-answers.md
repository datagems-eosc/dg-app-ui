# Chat answers

An answer to a question about datasets is a list, `result.entries[]`. Chat reads every entry and shows the parts in the returned order, inside one answer. New answers and reopened conversations are read the same way.

## Parts

The number in `result.kind` decides how an entry is shown. `kindName` is not used.

| Entry | Shown as |
| --- | --- |
| `1` Table, or a table without a `kind` (older saved answers) | The [data panel](expert-mode.md), with the SQL view and the query location map when the entry's SQL allows them |
| `2` Markdown | Formatted text in a bordered card, with the shared `Markdown` component. Its tables use the data panel, see [Tables in Markdown](#tables-in-markdown) |
| `0` None with a success status, or a table without columns, rows and SQL | "No rows returned." |
| Any other kind | "This part of the answer can't be shown yet." |

Every part and note has its own border. A table with columns and no rows is shown as an empty table. "No rows returned." and the note for other kinds each appear once, at the place of the first such entry.

## Failed parts

An entry's status is checked before its kind. An entry without a status takes the status of the whole answer. A successful entry with nothing to show, such as blank Markdown, counts as failed.

- When something can be shown, the parts that worked are shown with one note under them: "Part of this answer couldn't be loaded."
- When nothing can be shown, the answer reads "This question can't be answered from the selected data."
- When a part breaks while it is drawn, the same note takes its place and the rest of the answer stays.

The service's own failure text is neither shown nor logged. A new answer that is only partly shown logs a warning with the kind numbers.

## Generated text

Markdown in an answer is written by a service, so Chat turns on the `generated` option of `Markdown`:

- an image is not loaded; its alternative text is shown, or "Image" when it has none;
- a block of raw HTML is shown as plain text;
- `<br>` is a line break.

Dataset descriptions use the same component without this option.

## Tables in Markdown

`MarkdownTable` reads a Markdown table into the same `TableData` a Gateway table has and draws it in the same data panel. It has the Table view, the CSV download and, when a column holds ISO dates and another holds numbers, the Chart view. It has no SQL view or map.

- Headers are shown as written. A repeated header gets a number, and an empty one reads "Column 1".
- Cells are shown as written, with links, bold text and line breaks. Only dates in the time column are formatted.
- The CSV holds plain text and numbers. Footnote markers are left out.

Dataset descriptions keep the plain table of `Markdown`.

## When a table has a chart

The Chart view needs a column of ISO dates (`2020-07-01`, `2020-07` or a date with a time) with at least two different dates, and a numeric column. A month or year number is not read as a date. In a table from the Gateway, a number sent as text is not numeric; in a Markdown table it is.

## Sources

The Sources button lists the datasets of the parts that are shown, each once. A part with a `sources` list gives those datasets. A part without one gives the datasets the question was asked with, which only a new answer knows, so a table answer without the list has no Sources button when it is reopened or answers the first question of a chat (that answer is read from history).

## Adding a kind

1. Add the part to `AnswerPart` in `src/types/chat.d.ts`.
2. Add a function that reads the entry to `READERS` in `src/lib/answerParts/readAnswer.ts`. It returns the part, or `null` when there is nothing to show.
3. Draw the part in `src/components/ui/chat/answer/AnswerParts.tsx`.
