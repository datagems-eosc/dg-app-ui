### Chat Components

Components for the AI chat interface.

#### ChatInput

Text input for chat messages.

#### Features:
- Multi-line support
- Auto-resize
- Submit button
- File attachment option
- Character limit indicator
- Disabled state during processing

#### ChatMessages

Container for displaying chat conversation.

#### Features:
- Auto-scroll to bottom
- Loading states
- Empty state handling
- Message grouping
- Date separators

#### AIMessage

AI-generated message component.

#### Features:
- Markdown rendering
- Code syntax highlighting
- Source citations
- Copy to clipboard
- Expandable sections

#### DatasetChoiceRow

One proposed dataset in a Chat dataset proposal, shown as a selectable row.

#### Features:
- Checkbox that ticks or unticks the dataset in the chat selection
- Dataset name, with the dataset headline in smaller grey text under it
- Headline cut to 2 lines with an ellipsis; when it is cut, the full headline shows in the tooltip on hover and keyboard focus
- Name only when the dataset has no headline
- The whole row is clickable; Space toggles the focused checkbox
- Screen readers announce the name as the label and the headline as the description
- Disabled while Chat is waiting for an answer

#### UserMessage

User-sent message component.

#### Features:
- User avatar
- Timestamp
- Edit capability
- Delete option
- Consistent styling

#### DataTable

Table component for displaying data in AI responses.

#### Features:
- Sortable columns
- Responsive design
- Cell formatting
- Striped rows
- Loading states

#### TemperatureMap

Visualization component for temperature data.

#### Features:
- Color-coded heatmap
- Interactive tooltips
- Legend
- Responsive sizing
- Data point highlighting