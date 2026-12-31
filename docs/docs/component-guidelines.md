# Component guidelines

The UI is built with Tailwind CSS v4, Flowbite React and the primitives in `src/components/ui`. This page lists those primitives and the conventions for adding components. The general rules for React code are in [`frontend-engineering-guidelines.md`](https://github.com/datagems-eosc/dg-app-ui/blob/main/frontend-engineering-guidelines.md).

## Reuse order

For new UI, take the first option that fits:

1. A primitive from `src/components/ui`.
2. A Flowbite React component.
3. A new primitive in `src/components/ui`, with a story.

## UI primitives

The primitives in `src/components/ui` that the application uses. File names are relative to that folder. The component pages describe the ones with stories in more detail.

| Primitive | File | Purpose |
| --- | --- | --- |
| Avatar | `Avatar.tsx` | A user's picture, or initials when there is none |
| Button | `Button.tsx` | Buttons and button-styled links ([details](storybook-form-components.md#button)) |
| Checkbox | `Checkbox.tsx` | A checkbox with an optional label |
| Chip | `Chip.tsx` | A small rounded label ([details](storybook-form-components.md#chip)) |
| ConfirmationModal | `ConfirmationModal.tsx` | A dialog that asks to confirm an action |
| Dropdown | `Dropdown.tsx` | A menu opened from a trigger, with `DropdownItem` entries |
| ErrorMessage | `ErrorMessage.tsx` | Error text with the error details dialog ([details](storybook-display-components.md#errormessage)) |
| FoldedChipList | `FoldedChipList.tsx` | Chips on a set number of lines, then "+N more" ([details](storybook-display-components.md#foldedchiplist)) |
| FoldedNameList | `FoldedNameList.tsx` | Comma-separated names on a set number of lines ([details](storybook-display-components.md#foldednamelist)) |
| FoldedText | `FoldedText.tsx` | Long text with **Show more** ([details](storybook-display-components.md#foldedtext)) |
| HierarchicalDropdown | `HierarchicalDropdown.tsx` | Several choices from options grouped in categories, with search |
| Input | `Input.tsx` | A single-line text field ([details](storybook-form-components.md#input)) |
| Markdown | `Markdown.tsx` | Sanitised Markdown ([details](storybook-display-components.md#markdown)) |
| MarkdownEditor | `MarkdownEditor.tsx` | A Markdown field with preview ([details](storybook-form-components.md#markdowneditor)) |
| MultiSelect | `MultiSelect.tsx` | Several choices from a list, as a dropdown or inline |
| NoData | `NoData.tsx` | An empty state with an icon, a title and a description |
| Notice | `Notice.tsx` | A box that states the condition of a view ([details](storybook-display-components.md#notice)) |
| Radio | `Radio.tsx` | A group of radio buttons |
| Search | `Search.tsx` | A search field with a **Clear search** button |
| Select | `Select.tsx` | One choice from a list or from grouped options |
| ShortenedLink | `ShortenedLink.tsx` | An external address on one line ([details](storybook-display-components.md#shortenedlink)) |
| ShortenedName | `ShortenedName.tsx` | A name on one line, cut in the middle ([details](storybook-display-components.md#shortenedname)) |
| SmartSearch | `SmartSearch.tsx` | The **Smart search** switch with its description |
| SqlEditor | `SqlEditor.tsx` | An SQL editor ([details](storybook-form-components.md#sqleditor)) |
| Switch | `Switch.tsx` | A two-way switch with an icon and a label on each side |
| Textarea | `Textarea.tsx` | A multi-line field with an optional character count |
| Toast | `Toast.tsx` | A short success or error message that closes after three seconds by default |
| Tooltip | `Tooltip.tsx` | Text shown on hover, and on focus with `showOnFocus` |
| WorkingStatus | `WorkingStatus.tsx` | The waiting state while DataGEMS works ([details](storybook-display-components.md#workingstatus)) |

## Waiting and error states

A wait for DataGEMS to classify, search or answer uses `WorkingStatus`. An error shown to the user goes through `ErrorMessage`, inside a `Notice` when it needs a box.

## Tokens and type

Tailwind CSS v4 reads its theme from the `@theme` block in [`src/app/globals.css`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/app/globals.css). The project has no Tailwind configuration file. The block declares:

- the colour palette, including in-between steps such as `slate-350` and `gray-750`, and `--color-icon` for icons
- `font-sans` as Geist and `font-mono` as Geist Mono
- the shadows `shadow-s1`, `shadow-s2` and `shadow-s3`

The same file defines named type classes by role, size and weight, such as `text-body-14-medium` and `text-H6-18-semibold`. Text sizes come from these classes and the Tailwind type scale (`text-xs`, `text-sm`, `text-base`). New code uses the tokens rather than arbitrary values such as `text-[13px]` or a hex colour. New colours are added to `@theme`. The UI has one colour scheme, light.

## Where code goes

- Primitives: `src/components/ui/`.
- Feature components: `src/components/<Feature>/`, with their tests and stories beside them.
- Routes: `src/app/<area>/`.

## Stories

A new primitive gets a story file beside it, named `<Component>.stories.tsx`. [Storybook](storybook.md) lists the existing stories.

- Choose the `title` from the existing groups: `UI/` for primitives, `UI/Chat/` for Chat parts, or the feature folder name for feature components.
- Add `tags: ["autodocs"]` to get a **Docs** page.
- Show each variant and state the component supports, one story each.
- Use synthetic data only: no real dataset names, identifiers or user data.
- A component that reads a context gets its provider in a decorator, as the `DatasetCard` story does with the session and dataset providers.
- A component that uses the App Router needs `parameters: { nextjs: { appDirectory: true } }`.
