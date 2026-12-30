# Text and status

Components that show messages, waiting states, Markdown and long text. Each entry names its Storybook title and source file. [Storybook](storybook.md) explains how to open the stories.

## ErrorMessage

Shows the text of an error that the UI presents to the user. When the error carries a reference or a chain of service messages, an info button labelled **Show error details** follows the text. It opens the "Error details" dialog, which lists each message with its "Reference" and has a **Copy error details** button. An error without details shows its text alone. [Error Messages](error-messages.md#error-details) describes which text is shown.

Storybook title `UI/ErrorMessage`, source [`src/components/ui/ErrorMessage.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/ErrorMessage.tsx).

## Notice

A box that states the condition of a view, with an icon beside a short title and an optional body. It has no close control.

Storybook title `UI/Notice`, source [`src/components/ui/Notice.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/Notice.tsx).

| Prop | Values | Default |
| --- | --- | --- |
| `tone` | `neutral`, `caution`, `problem`, `success` | required |
| `active` | a spinner in place of the tone icon | `false` |
| `emphasis` | a larger title, for the main outcome of a view | `false` |
| `wrap` | `anywhere` for file names and IDs, `words` for sentences | `anywhere` |

`actions` holds buttons under the text. `icon={false}` hides the icon. `InlineNotice`, from the same file, is the compact form for a line inside a panel. Its success tone uses the info icon.

## WorkingStatus

The waiting state while DataGEMS classifies, searches or answers: the pulsing DataGEMS mark with a status message that changes every six seconds.

Storybook title `UI/WorkingStatus`, source [`src/components/ui/WorkingStatus.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/WorkingStatus.tsx).

`messages` lists the messages in order. With `repeat` (the default), they start over after the last one. With `repeat={false}`, the last message stays. `elapsed` adds the waiting time as `m:ss`. Screen readers hear one message once: `announcement` when it is set, otherwise the first message. With reduced motion, the mark does not pulse and the first message stays.

## Markdown

Renders Markdown, including GitHub Flavored Markdown tables, and passes the output through `rehype-sanitize`. Links open in a new tab.

Storybook title `UI/Markdown`, source [`src/components/ui/Markdown.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/Markdown.tsx).

The `full` variant, the default, renders headings, lists, quotes, tables and code blocks. The `compact` variant renders everything inline, for previews of one or two lines. `generated` is for text written by a service: an image is shown as its alt text, an HTML block is shown as text and `<br>` becomes a line break. [Chat Answers](chat-answers.md#generated-text) describes generated text in answers.

## FoldedText

Long text cut to a number of lines, with **Show more** and **Show less**. The dataset page uses it for the description and the citation.

Storybook title `UI/FoldedText`, source [`src/components/ui/FoldedText.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/FoldedText.tsx).

`lines` sets the lines shown while folded. `narrow` sets fewer lines below a given width. The toggle appears only when folding hides at least two lines. `markdown` renders the text as Markdown. `about` ends the toggle's accessible name, as in "Show more of the citation". Links below the cut leave the tab order while the text is folded.

## FoldedChipList

Chips kept to whole items on two lines, then a "+N more" toggle that opens the list. **Show less** closes it again. The dataset page uses it for keywords and fields of science.

Storybook title `UI/FoldedChipList`, source [`src/components/ui/FoldedChipList.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/FoldedChipList.tsx).

`lines` changes the number of lines. `visibleItems` shows a set number of chips instead. `label` names the list. String items are trimmed and duplicates are dropped. `keyedItems` keeps entries that share a label apart. A chip cut to the width shows its whole text in a tooltip.

## FoldedNameList

Names as comma-separated text on two lines: as many whole names as fit, then "+N more". A name is never cut with an ellipsis, and at least one name is shown. The dataset page uses it for languages and countries.

Storybook title `UI/FoldedNameList`, source [`src/components/ui/FoldedNameList.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/FoldedNameList.tsx).

`lines` changes the number of lines. `about` ends the toggle's accessible name, as in "+3 more countries".

## ShortenedLink

An external address on one line that opens in a new tab. A long address loses the middle of its path and keeps its host. The whole address is in the tooltip and in the link's accessible name. The dataset page uses it for the source link.

Storybook title `UI/ShortenedLink`, source [`src/components/ui/ShortenedLink.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/ShortenedLink.tsx).

## ShortenedName

A name on one line, such as a file name. A name that does not fit loses its middle, so its start and its extension stay. The whole name is in the tooltip and is what assistive technology reads. `onCutChange` reports whether the name is cut. The file list of the dataset page uses it.

Storybook title `UI/ShortenedName`, source [`src/components/ui/ShortenedName.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/ShortenedName.tsx).
