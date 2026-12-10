import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ErrorMessage } from "./ErrorMessage";

const meta: Meta<typeof ErrorMessage> = {
  title: "UI/ErrorMessage",
  component: ErrorMessage,
  parameters: {
    layout: "padded",
  },
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <p className="text-[14px] text-red-600 text-center">
        <Story />
      </p>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof ErrorMessage>;

export const SystemErrorWithReference: Story = {
  args: {
    error: {
      text: "The service is temporarily unavailable.",
      reference: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    },
  },
};

export const UserMessageWithChain: Story = {
  args: {
    error: {
      text: "The question cannot be answered from this dataset.",
      chain: [
        "The request could not be completed because a platform service failed.",
        "The question cannot be answered from this dataset.",
      ],
    },
  },
};

export const UserMessage: Story = {
  args: {
    error: { text: "No valid RAG results were provided." },
  },
};
