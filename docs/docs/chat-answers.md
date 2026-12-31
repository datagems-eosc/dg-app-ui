# Chat answers

An answer to a question about datasets is a list. Chat reads every item and shows the parts in the returned order, inside one answer. New answers and reopened conversations are read the same way.

Chat reads two response shapes into the same parts:

| Response | Reader in `src/lib/answerParts/` |
| --- | --- |
| `result.outputs[]`, or `result.errors[]` alone: typed outputs | `readOutputs` |
| `result.entries[]`, returned by `in-data-explore` and held by saved conversations | `readAnswer` |

`src/lib/messageUtils.ts` chooses the reader: a response with `outputs` or `errors` goes to `readOutputs`, any other to `readAnswer`. The rules both readers share are in `parts.ts`. Chat calls `POST /search/in-data-explore`, whose answers hold `result.entries[]`. `readOutputs` reads the typed-output shape, `result.outputs[]`, with the names listed under [Typed outputs](#typed-outputs).

## Conversations

The first question and answer of a new chat stay on screen while the address changes to the new conversation. `src/lib/firstTurns.ts` hands them over in memory, and the stored conversation takes their place once it is read. When the user leaves a new chat while its first question runs, the question runs to the end and its conversation is listed under **RECENT CHATS**.

A reopened conversation selects the datasets chosen in this tab, else those saved to the conversation, else those of its latest proposal. Only datasets the user can search are selected.

A search that finds no datasets is answered with "No datasets matched your question. Try rephrasing it or ask about another topic." When it finds datasets and the user can search none of them, the answer is "The datasets found for this question aren't available now."

## Parts

The number in `result.kind` decides how an entry is shown.

| Entry | Shown as |
| --- | --- |
| `1` Table, or a table without a `kind` | The [data panel](expert-mode.md), with the SQL view and the query location map when the entry's SQL allows them |
| `2` Markdown | Formatted text in a bordered card, with the shared `Markdown` component. Its tables use the data panel, see [Tables in Markdown](#tables-in-markdown) |
| `0` None with a success status, or a table without columns, rows and SQL | "No rows returned." |
| Any other kind | "This part of the answer can't be shown yet." |

Every part and note has its own border. A table with columns and no rows is shown as an empty table. "No rows returned." and the note for other kinds each appear once, at the place of the first such entry.

## Typed outputs

In `result.outputs[]`, `kind` decides how an output is shown. It is read as a name, in any letter case. When the Gateway sends a number, as it does for entries, the name comes from `kindName`. The same goes for `status` and `statusName`. A status that can't be read counts as not complete; an answer without a status counts as complete.

| Output | Shown as |
| --- | --- |
| `Markdown`, with `markdown` | The same as a Markdown entry |
| `Table`, with `columns`, `rows`, `sql` and `datasetId` in `table` | The same as a table entry. `columns` and `rows` have the form of `TableData`; without `sql` there is no SQL view |
| `Text` and `Message`, with `text` | Plain text in a bordered box |
| Any other kind | "This part of the answer can't be shown yet." |

A table without a list of `columns` counts as failed. When it has `sql`, the SQL view is shown.

## Failed parts

An entry's status is checked before its kind. An entry without a status takes the status of the whole answer. A successful entry with nothing to show, such as blank Markdown, counts as failed.

An output has no status of its own. An answer made of outputs has a failed part when `errors` is not empty, when `status` is something other than `Complete`, or when an output has nothing to show. A `Failed` answer with a `Message` is the exception: the message says why there is no answer, so the note is added only when there are also errors.

- When something can be shown, the parts that worked are shown with one note under them: "Part of this answer couldn't be loaded."
- When nothing can be shown, the answer reads "This question can't be answered from the selected data."
- When a part breaks while it is drawn, the same note takes its place and the rest of the answer stays.

The failure text of an entry is neither shown nor logged. A new answer that is only partly shown logs a warning with the kind numbers, or with the output kinds Chat knows and "other" for the rest.

### Errors next to outputs

Each item of `result.errors` is read in the common error format, by the rules of [Error messages](error-messages.md) for a failed request:

- A message marked `visibility: "user"` replaces the cannot-answer text. In a partial answer it is shown under "Part of this answer couldn't be loaded."
- Any other error keeps Chat's own text, and its message is not shown.
- The info button opens the error details when there is a `correlationId`, or more than one message for users.

One error is shown: the first with a message for users, otherwise the first with a `correlationId`. The log of a new answer keeps the details of that error when it has a `correlationId`, without its message.

## Generated text

Markdown in an answer is written by a service, so Chat turns on the `generated` option of `Markdown`:

- an image is not loaded, and its alternative text is shown, or "Image" when it has none;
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

The Chart view needs a column of ISO dates (`2020-07-01`, `2020-07` or a date with a time) with at least two different dates, and a numeric column. A month or year number alone is not a date. In a table from the Gateway, a numeric column holds JSON numbers. In a Markdown table, a column of number text is numeric.

## Sources

The **Sources** button lists the datasets of the parts that are shown, each once. A part with a `sources` list gives those datasets. A part without one gives the datasets a new answer was asked with. The button is shown when at least one dataset is listed.

For outputs, the sources are the datasets named in the `sources` of the shown outputs and by `datasetId` in the shown tables. When none is named, they are the datasets a new answer was asked with. A `Message` gives none.

## Adding a kind

1. Add the part to `AnswerPart` in `src/types/chat.d.ts`.
2. Add a function that reads the entry to `READERS` in `src/lib/answerParts/readAnswer.ts`, or the output to `READERS` in `readOutputs.ts`. It returns the part, or `null` when there is nothing to show.
3. Draw the part in `src/components/ui/chat/answer/AnswerParts.tsx`.
