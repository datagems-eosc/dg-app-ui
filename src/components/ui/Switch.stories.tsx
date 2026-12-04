import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Eye, Grid2X2, ListChecks, Pencil } from "lucide-react";
import { useState } from "react";
import Switch from "./Switch";

const meta: Meta<typeof Switch> = {
  title: "UI/Switch",
  component: Switch,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  render: function ControlledSwitch(args) {
    const [value, setValue] = useState(args.value);
    return <Switch {...args} value={value} onChange={setValue} />;
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const EditorMode: Story = {
  args: {
    label: "Editor mode",
    leftLabel: "Edit",
    rightLabel: "Preview",
    leftIcon: Pencil,
    rightIcon: Eye,
    value: "left",
  },
};

export const DatasetLayout: Story = {
  args: {
    label: "Dataset layout",
    leftLabel: "List view",
    rightLabel: "Grid view",
    leftIcon: ListChecks,
    rightIcon: Grid2X2,
    value: "right",
    iconOnly: true,
  },
};

export const CollectionAction: Story = {
  args: {
    label: "Collection action",
    leftLabel: "Create New",
    rightLabel: "Add to existing",
    value: "right",
    variant: "filled",
  },
};
