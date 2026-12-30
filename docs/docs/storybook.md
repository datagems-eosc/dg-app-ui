# Storybook

Storybook shows the components of the UI one at a time, outside the application. The UI uses Storybook 10 with the `@storybook/nextjs-vite` framework. Every story loads the application stylesheet, `src/app/globals.css`, and the Geist fonts, so a component looks the same as in the application. The configuration is in [`.storybook/main.ts`](https://github.com/datagems-eosc/dg-app-ui/blob/main/.storybook/main.ts) and [`.storybook/preview.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/.storybook/preview.tsx).

## Running Storybook

From the repository root, start Storybook on port 6006:

```bash
pnpm storybook
```

Build a static copy into `storybook-static/`:

```bash
pnpm build-storybook
```

## Stories

A story file sits next to its component and is named `<Component>.stories.tsx`. Storybook loads every story file under `src/`. The `title` field of a story file sets its group and name in the sidebar. Most story files carry the `autodocs` tag, which adds a **Docs** page with the component's props. [Component guidelines](component-guidelines.md#stories) lists the conventions for new stories.

These addons extend the stories:

- The docs addon builds the **Docs** pages.
- The accessibility addon runs automated accessibility checks on each story and lists the results in its panel.
- The Vitest addon lets the `storybook` project in `vitest.config.ts` render the stories as tests in headless Chromium. [Testing](qa.md) describes the test layers.

## Story index

The index lists the 26 story files under `src/components/`. Component paths are relative to that folder.

| Storybook title | Component | What the stories show |
| --- | --- | --- |
| `UI/Button` | `ui/Button.tsx` | The five variants, three sizes, icon and icon-only buttons, a link, and the disabled, dark disabled and busy states |
| `UI/Chip` | `ui/Chip.tsx` | The seven colours, the outline variant, the three sizes and a removable chip |
| `UI/ErrorMessage` | `ui/ErrorMessage.tsx` | A message alone, a message with a reference and a message with a chain of service messages |
| `UI/FoldedChipList` | `ui/FoldedChipList.tsx` | A few and many chips, a two-item preview, a very long item and a long string without spaces |
| `UI/FoldedNameList` | `ui/FoldedNameList.tsx` | One name, many names and a long name |
| `UI/FoldedText` | `ui/FoldedText.tsx` | Short text, long text and long Markdown |
| `UI/Input` | `ui/Input.tsx` | Label, required, error, left and right icons, the large size and the disabled state |
| `UI/Markdown` | `ui/Markdown.tsx` | The full and compact variants, sanitised input, a quote with a table, and generated text |
| `UI/MarkdownEditor` | `ui/MarkdownEditor.tsx` | The editor with a character count, and with an error |
| `UI/Notice` | `ui/Notice.tsx` | The four tones, a running notice with an action, inline notices, word wrapping, a list body and error details |
| `UI/ShortenedLink` | `ui/ShortenedLink.tsx` | Short and long addresses, and an address without break points |
| `UI/ShortenedName` | `ui/ShortenedName.tsx` | A short name, an uploaded file name with codes and a long name without spaces |
| `UI/SqlEditor` | `ui/SqlEditor.tsx` | A generated query, an empty editor, a long line at phone width and table suggestions |
| `UI/WorkingStatus` | `ui/WorkingStatus.tsx` | The waiting states of Home, Chat (with elapsed time) and Smart search |
| `UI/Chat/AnswerParts` | `ui/chat/answer/AnswerParts.tsx` | Plain text, Markdown with a result table, a Markdown table, no rows, and answers with a part that is not shown |
| `UI/Chat/ChatRecommendations` | `ui/chat/ChatRecommendations.tsx` | One, four and six suggested questions, loading, empty and phone width |
| `UI/Chat/DatasetChoiceRow` | `ui/chat/DatasetChoiceRow.tsx` | Selected, unselected, a long headline, no headline, disabled and a narrow screen |
| `UI/Chat/RecommendationsSkeleton` | `ui/chat/RecommendationsSkeleton.tsx` | The loading placeholder for suggested questions |
| `Datasets/DatasetCard` | `DatasetCard/DatasetCard.tsx` | A card with **Select** and **Add**, and a card whose **Select** is disabled |
| `DatasetDetails/DatasetPermissionsSection` | `DatasetDetailsPage/DatasetSidebar/DatasetPermissionsSection.tsx` | Known permissions, an empty answer, unavailable permissions and every permission with **Manage** |
| `DatasetDetails/DatasetVisibilitySection` | `DatasetDetailsPage/DatasetSidebar/DatasetVisibilitySection.tsx` | The **Open Access**, **Restricted** and **Sharing not verified** chips |
| `DatasetDetailsPage/DatasetOverview` | `DatasetDetailsPage/DatasetOverview/DatasetOverview.tsx` | Typical values, many and long values, a shared source and licence, sparse values and an empty overview |
| `Dataset Onboarding/Processing View` | `DatasetOnboarding/ProcessingView.tsx` | The progress page while running, after a failure, when complete, during access checks, with stale updates and with an invalid link |
| `Dataset Onboarding/Stage List` | `DatasetOnboarding/StageList.tsx` | Stage rows while running, after a failure, in every stage state and with unrecognised or unordered steps |
| `DatasetPermissions/DatasetAccessView` | `DatasetPermissions/DatasetAccessView.tsx` | The group access dialog while loading, with known grants, with the grant-only form, after a failed read and with changes in progress or settled |
| `Language/AnswerSources` | `LanguageAnswer/AnswerSources.tsx` | Text passages shown one at a time, with and without a title or dataset link, and a long passage |

## Component pages

The components used in the application are described by area:

- [Controls and editors](storybook-form-components.md): Button, Input, Chip, MarkdownEditor, SqlEditor.
- [Text and status](storybook-display-components.md): ErrorMessage, Notice, WorkingStatus, Markdown and the folding and shortening components.
- [Dataset components](storybook-dataset-components.md): the dataset card, the dataset page sections, the access dialog and the onboarding progress page.
- [Chat and answer components](storybook-chat-components.md): suggested questions, the dataset proposal row and answer parts.

[Component guidelines](component-guidelines.md) lists the other primitives and the conventions for new components.
