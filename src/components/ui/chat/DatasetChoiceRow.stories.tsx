import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import DatasetChoiceRow from "./DatasetChoiceRow";

const meta: Meta<typeof DatasetChoiceRow> = {
  title: "UI/Chat/DatasetChoiceRow",
  component: DatasetChoiceRow,
  parameters: {
    layout: "padded",
  },
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="max-w-[640px]">
        <Story />
      </div>
    ),
  ],
  args: {
    id: "airbnb",
    name: "Airbnb Prices in European Cities",
    headline:
      "Dataset on Airbnb pricing and key influencers across major European cities",
    checked: true,
    disabled: false,
    onToggle: fn(),
  },
  argTypes: {
    checked: { control: "boolean" },
    disabled: { control: "boolean" },
    headline: { control: "text" },
  },
};

export default meta;
type Story = StoryObj<typeof DatasetChoiceRow>;

export const Selected: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText(args.name));
    await expect(args.onToggle).toHaveBeenCalledWith("airbnb");
  },
};

export const Unselected: Story = {
  args: {
    id: "wikipedia",
    name: "Wikipedia Subset",
    headline: "Wikipedia subset linked to EncycNet corpus",
    checked: false,
  },
};

export const LongHeadline: Story = {
  args: {
    headline:
      "Hourly temperature, humidity, precipitation and wind observations from weather stations across Basel and the surrounding region, cleaned and aligned to UTC since 1990",
  },
};

export const NoHeadline: Story = {
  args: {
    id: "wind",
    name: "Wind",
    headline: undefined,
  },
};

export const Disabled: Story = {
  args: {
    disabled: true,
  },
};

export const NarrowScreen: Story = {
  args: LongHeadline.args,
  globals: { viewport: { value: "mobile1", isRotated: false } },
};
