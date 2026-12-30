# Chat and answer components

Components of Chat: the dataset proposal, the parts of an answer and the suggested questions under it. Each entry names its Storybook title and source file. [Storybook](storybook.md) explains how to open the stories.

## DatasetChoiceRow

One dataset in the dataset proposal that Chat shows before it answers. The row is a label with a checkbox, the dataset name and a headline, so a click on the name or the headline also toggles the checkbox and calls `onToggle`. The headline is cut to two lines, and the whole headline appears in a tooltip. `disabled` greys out the text and disables the checkbox.

Storybook title `UI/Chat/DatasetChoiceRow`, source [`src/components/ui/chat/DatasetChoiceRow.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/chat/DatasetChoiceRow.tsx).

## AnswerParts

Renders the parts of a Chat answer in order. Text parts and Markdown parts appear in bordered boxes. Markdown is rendered as generated text, and its tables use `MarkdownTable`. A result table part is shown by `AnswerSection`, which holds the [Answer Data Panel](expert-mode.md). A result without rows shows "No rows returned." A part the UI does not show gets a neutral notice in its place.

When `hasMissingPart` is set, the parts end with the note "Part of this answer couldn't be loaded." A service message passed as `error` appears with it through [ErrorMessage](storybook-display-components.md#errormessage). A part that fails to render is replaced by the same note. [Chat Answers](chat-answers.md#parts) lists the part kinds.

Storybook title `UI/Chat/AnswerParts`, source [`src/components/ui/chat/answer/AnswerParts.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/chat/answer/AnswerParts.tsx).

## ChatRecommendations

Suggested next questions under a Chat answer, headed **You could also ask**. Each suggestion is a `tertiary` [Button](storybook-form-components.md#button) with a search icon, and long suggestions wrap inside it. A click passes the question to `onRecommendationClick`. While `isLoading` is set, the component shows [RecommendationsSkeleton](#recommendationsskeleton). Without suggestions it renders nothing.

Storybook title `UI/Chat/ChatRecommendations`, source [`src/components/ui/chat/ChatRecommendations.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/chat/ChatRecommendations.tsx).

## RecommendationsSkeleton

The loading placeholder for suggested questions: a pulsing grey bar for the heading and four for the suggestions. Screen readers hear "Loading recommendations".

Storybook title `UI/Chat/RecommendationsSkeleton`, source [`src/components/ui/chat/RecommendationsSkeleton.tsx`](https://github.com/datagems-eosc/dg-app-ui/blob/main/src/components/ui/chat/RecommendationsSkeleton.tsx).
