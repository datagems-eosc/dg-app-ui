# Controls and editors

Buttons, fields, chips and the two editors of the UI. Each entry names its Storybook title and source file. [Storybook](storybook.md) explains how to open the stories.

## Button

The standard button. With `href`, it renders a Next.js link with the same styles.

Storybook title `UI/Button`, source [`src/components/ui/Button.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/Button.tsx).

| Prop | Values | Default |
| --- | --- | --- |
| `variant` | `primary`, `outline`, `secondary`, `ghost`, `tertiary` | `primary` |
| `size` | `icon`, `sm`, `smPlus`, `md`, `lg` | `md` |
| `disabledTone` | `light`, `dark` | `light` |
| `busy` | `true`, `false` | `false` |

`icon` is a square button for an icon alone. Give it an `aria-label`. `smPlus` has the height of `sm` with body-size text. `disabledTone="dark"` keeps a disabled primary button in a faded primary colour. A busy button sets `aria-busy` and `aria-disabled`, ignores clicks and stays focusable.

## Input

A single-line text field with an optional label, icons and error text. All other `<input>` attributes pass through.

Storybook title `UI/Input`, source [`src/components/ui/Input.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/Input.tsx).

| Prop | Values | Default |
| --- | --- | --- |
| `size` | `medium`, `large` | `medium` |
| `label` | text, linked to the field through `name` | none |
| `error` | text shown under the field | none |
| `icon`, `rightIcon` | an icon inside the field, left or right | none |

`required` adds a red asterisk to the label. An error turns the label and the border red. A disabled field shows its text and border in light grey.

## Chip

A small rounded label for a category, a status or a selected value. With `onRemove`, it shows a cross button that calls it.

Storybook title `UI/Chip`, source [`src/components/ui/Chip.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/Chip.tsx).

| Prop | Values | Default |
| --- | --- | --- |
| `variant` | `regular`, `outline` | `regular` |
| `color` | `default`, `grey`, `info`, `success`, `warning`, `error`, `smart-search` | `default` |
| `size` | `xs`, `sm`, `md` | `md` |

## MarkdownEditor

A Markdown field for long text, such as the dataset description in the form for adding a dataset. The toolbar holds heading, bold, italic, bulleted and numbered lists, link, inline code and code block. An **Edit** and **Preview** switch at the end of the toolbar shows the text as the [Markdown](storybook-display-components.md#markdown) component renders it.

Storybook title `UI/MarkdownEditor`, source [`src/components/ui/MarkdownEditor.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/MarkdownEditor.tsx).

Props: `label`, `value`, `onChange`, `placeholder`, `required`, `error`, `maxLength` and `height` (240 pixels by default). With `maxLength`, a count such as `42/3000` sits under the field.

## SqlEditor

An SQL editor with syntax highlighting, built on CodeMirror 6. The editor code loads on first use. Until it has loaded, the SQL is shown as text in the same box. Long lines wrap. The [Answer Data Panel](expert-mode.md#editing) uses it to show and edit the SQL of an answer.

Storybook title `UI/SqlEditor`, source [`src/components/ui/SqlEditor.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/SqlEditor.tsx).

| Prop | Effect |
| --- | --- |
| `label` | Accessible name of the editor (required) |
| `onSubmit` | Runs on Ctrl+Enter, or Cmd+Enter on macOS |
| `tableOptions` | Table names offered as suggestions while typing |
| `readOnly` | Shows the SQL highlighted, without editing |
