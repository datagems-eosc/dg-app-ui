import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SessionProvider } from "next-auth/react";
import { DatasetProvider } from "@/contexts/DatasetContext";
import { CHAT_SELECT_DISABLED_REASON } from "@/lib/chatSelection/permission";
import DatasetCard from "./DatasetCard";

const meta: Meta<typeof DatasetCard> = {
  title: "Datasets/DatasetCard",
  component: DatasetCard,
  parameters: {
    layout: "padded",
  },
  tags: ["autodocs"],
  decorators: [
    // No session, so the favourites provider sends no request.
    (Story) => (
      <SessionProvider session={null}>
        <DatasetProvider>
          <div className="max-w-xl">
            <Story />
          </div>
        </DatasetProvider>
      </SessionProvider>
    ),
  ],
  args: {
    dataset: {
      id: "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75",
      title: "Air quality in Athens",
      category: "Weather",
      description: "Hourly PM2.5 and NO2 readings from city stations.",
      size: "12 MB",
      lastUpdated: "2026-10-01",
      tags: [],
      collections: [{ id: "c1", name: "Meteo Collection", code: "meteo" }],
    },
    showSelectButton: true,
    showAddButton: true,
    onSelect: () => {},
    onAddToCollection: () => {},
  },
};

export default meta;
type Story = StoryObj<typeof DatasetCard>;

/** The user may search the dataset, so it can be selected for chat. */
export const Default: Story = {};

/** Browse-only dataset: Select is disabled and says why (CS-02). */
export const SelectDisabled: Story = {
  args: {
    selectDisabledReason: CHAT_SELECT_DISABLED_REASON,
  },
};
