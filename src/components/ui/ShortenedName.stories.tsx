import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ShortenedName } from "./ShortenedName";

const meta: Meta<typeof ShortenedName> = {
  title: "UI/ShortenedName",
  component: ShortenedName,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div
        className="text-sm leading-6 text-gray-750"
        style={{ width: 240, resize: "horizontal", overflow: "auto" }}
      >
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof ShortenedName>;

export const Short: Story = { args: { name: "readings.csv" } };
export const UploadedWithCodes: Story = {
  args: {
    name: "smoke-readings.d60ba85b23964e47a2d66ac0b09a5411.9fabdb30-ef40-4bb1-b47a-dc0f28798b80.csv",
  },
};
export const Unbroken: Story = { args: { name: `${"x".repeat(120)}.json` } };
