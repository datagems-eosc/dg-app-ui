import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import type { Passage } from "@/lib/languageAnalysis/parse";
import { AnswerSources } from "./AnswerSources";

const passages: Passage[] = [
  {
    content:
      "Vienna lies on the Danube, which divides the city from north-east to south-west.",
    datasetId: "5f0c1d2e-0000-4000-8000-000000000001",
    entryId: "article_Danube",
    title: "Danube",
    year: "1911",
    language: "en",
    features: null,
  },
  {
    content:
      "The old town of Vienna is a heritage site with buildings from many centuries.",
    datasetId: "5f0c1d2e-0000-4000-8000-000000000001",
    title: "Old town",
    features: null,
  },
  {
    content:
      "Coffee houses have been part of everyday life in Vienna since the seventeenth century.",
    datasetId: "5f0c1d2e-0000-4000-8000-000000000002",
    title: "Coffee houses",
    features: null,
  },
];

const meta: Meta<typeof AnswerSources> = {
  title: "Language/AnswerSources",
  component: AnswerSources,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  args: { passages },
};

export default meta;
type Story = StoryObj<typeof AnswerSources>;

export const FirstPassage: Story = {};

function StartingAt({ start }: { start: number }) {
  const [index, setIndex] = useState(start);
  return (
    <AnswerSources
      passages={passages}
      selectedIndex={index}
      onSelect={setIndex}
    />
  );
}

export const MiddlePassage: Story = { render: () => <StartingAt start={1} /> };

export const LastPassage: Story = { render: () => <StartingAt start={2} /> };

export const WithoutTitle: Story = {
  args: { passages: [{ ...passages[0], title: undefined }] },
};

export const WithoutDatasetId: Story = {
  args: { passages: [{ ...passages[1], datasetId: undefined }] },
};

export const LongText: Story = {
  args: {
    passages: [
      {
        ...passages[2],
        content: Array.from(
          { length: 8 },
          () =>
            "Coffee houses served as reading rooms, meeting places and offices for writers, who spent whole days there over a single cup.",
        ).join(" "),
      },
    ],
  },
};
