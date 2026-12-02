import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { profiledDatasets } from "@/data/profilerDatasets";
import type { ProfiledDataset } from "@/types/profiler";
import ProfilerDatasetsView from "./ProfilerDatasetsView";

const meta: Meta<typeof ProfilerDatasetsView> = {
  title: "Profiler/ProfilerDatasetsView",
  component: ProfilerDatasetsView,
  parameters: { layout: "fullscreen" },
};

export default meta;
type Story = StoryObj<typeof ProfilerDatasetsView>;

export const Default: Story = {
  args: { datasets: profiledDatasets },
};

const withFailed: ProfiledDataset[] = [
  ...profiledDatasets,
  {
    id: "c3d4e5f6-7a8b-4c9d-8e1f-2a3b4c5d6e7f",
    streamName: "ds_air_quality_stream",
    title: "Air-quality sensor network",
    category: "Weather",
    shape: "single-table",
    status: "failed",
    columnsProfiled: 12,
    stations: 40,
    recordsComputed: 0,
    lastProfiledAt: "2026-12-01T03:00:00Z",
    note: "Last run failed: source database unreachable.",
  },
];

export const AllStatuses: Story = {
  args: { datasets: withFailed },
};

export const Empty: Story = {
  args: { datasets: [] },
};
