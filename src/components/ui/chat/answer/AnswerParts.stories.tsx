import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { AnswerPart } from "@/types/chat";
import { AnswerParts } from "./AnswerParts";

const timeSeriesText: AnswerPart = {
  type: "markdown",
  markdown: [
    "### Athens, first days of July 2024",
    "",
    "The warmest day was **3 July**.",
    "",
    "| Day | Mean (°C) | Max (°C) | Remarks |",
    "| --- | ---: | ---: | --- |",
    "| 2024-07-01 | 27.1 | 34.4 | Complete |",
    "| 2024-07-02 | 28.6 | 36.2 | Two hours are missing, so the mean is less certain than on the other days |",
    "| 2024-07-03 | 30.2 | **38.9** | Complete |",
  ].join("\n"),
};

const tableText: AnswerPart = {
  type: "markdown",
  markdown: [
    "| Year | Station | Rain (mm) |",
    "| --- | --- | ---: |",
    "| 2023 | [Tatoi](https://example.org/tatoi) | 402.6 |",
    "| 2024 | [Elliniko](https://example.org/elliniko) | 318.2 |",
  ].join("\n"),
};

const tableEntry: AnswerPart = {
  type: "table",
  sqlQuery: "SELECT day, avg_tmean_celsius FROM weather ORDER BY day",
  table: {
    columns: [
      { columnNumber: 0, name: "day" },
      { columnNumber: 1, name: "avg_tmean_celsius" },
    ],
    rows: [27.12, 28.64, 30.21].map((value, rowNumber) => ({
      rowNumber,
      cells: [
        { column: "day", value: `2024-07-0${rowNumber + 1}` },
        { column: "avg_tmean_celsius", value },
      ],
    })),
  },
};

const meta: Meta<typeof AnswerParts> = {
  title: "UI/Chat/AnswerParts",
  component: AnswerParts,
  parameters: { layout: "padded" },
};

export default meta;
type Story = StoryObj<typeof AnswerParts>;

export const PlainText: Story = {
  args: {
    parts: [
      { type: "text", text: "The selected datasets hold no rainfall data." },
    ],
  },
};

export const MarkdownAndTable: Story = {
  args: { parts: [timeSeriesText, tableEntry] },
};

export const OnlyMarkdownTable: Story = {
  args: { parts: [tableText] },
};

export const NoRows: Story = {
  args: { parts: [{ type: "noRows" }] },
};

export const PartlyShown: Story = {
  args: { parts: [tableText, { type: "unsupported" }], hasMissingPart: true },
};

export const PartlyShownWithServiceMessage: Story = {
  args: {
    parts: [tableText],
    hasMissingPart: true,
    error: {
      text: "The question cannot be answered from this dataset.",
      chain: [
        {
          message: "The question cannot be answered from this dataset.",
          correlationId: "50c7a41b-757f-440d-a4e8-eef5be144cb2",
        },
      ],
    },
  },
};
