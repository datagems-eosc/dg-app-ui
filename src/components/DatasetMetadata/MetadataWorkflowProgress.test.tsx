import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { succeededReadableView } from "@/components/DatasetOnboarding/fixtures";
import {
  asDatasetId,
  asProcessInstanceId,
  asStepDefinitionId,
  type OnboardingView,
} from "@/lib/datasetOnboarding/types";
import { MetadataWorkflowProgress } from "./MetadataWorkflowProgress";

const expected = {
  id: "0d6f2a3c-1b44-4e9a-8f07-52c1a7d9e380",
  name: "Coastal readings",
  headline: "Daily readings",
  description: "Updated coastal temperature description.",
  keywords: [],
  fieldOfScience: [],
  license: "cc-by-4.0",
  datePublished: "2024-06-18",
};
const readMetadata = vi.fn();
let processView = succeededReadableView;
let reportedDataset = asDatasetId(expected.id);

beforeEach(() => {
  readMetadata.mockReset();
  processView = succeededReadableView;
  reportedDataset = asDatasetId(expected.id);
});

vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({ datasetMetadata: { read: readMetadata } }),
}));

vi.mock("@/hooks/useDatasetOnboardingRoute", () => ({
  useDatasetOnboardingRoute: () => ({
    view: processView,
    snapshot: { datasetId: reportedDataset },
    auth: "available",
    phase: "stopped",
  }),
}));

it("labels known Gateway tasks and preserves an unknown wire status", () => {
  processView = {
    ...succeededReadableView,
    stages: [
      {
        stepDefinitionId: asStepDefinitionId("metadata-search"),
        taskId: "update_cdd",
        kind: { kind: "unknown", code: 102 },
        state: "unknown",
        statusCode: 4,
      },
    ],
  } satisfies OnboardingView;
  readMetadata.mockResolvedValue(expected);
  render(
    <MetadataWorkflowProgress
      datasetId={expected.id}
      job={{ id: asProcessInstanceId("prototype-process"), expected }}
      onDone={vi.fn()}
    />,
  );
  expect(screen.getByText("Refresh the search index")).toBeInTheDocument();
  expect(
    screen.getByText("Status unavailable", { exact: true }),
  ).toBeInTheDocument();
});

it("rechecks saved metadata after a failed read without losing completed progress", async () => {
  readMetadata.mockRejectedValueOnce(new Error("Temporary read failure"));
  readMetadata.mockResolvedValueOnce(expected);

  render(
    <MetadataWorkflowProgress
      datasetId={expected.id}
      job={{ id: asProcessInstanceId("prototype-process"), expected }}
      onDone={vi.fn()}
    />,
  );
  expect(
    await screen.findByText("We couldn't verify the saved metadata"),
  ).toBeInTheDocument();
  expect(screen.getByText("Metadata processing complete")).toBeInTheDocument();

  await userEvent.click(
    screen.getByRole("button", { name: "Check saved metadata" }),
  );

  expect(
    await screen.findByText("Dataset metadata verified"),
  ).toBeInTheDocument();
  expect(readMetadata).toHaveBeenCalledTimes(2);
  expect(readMetadata.mock.calls[1]?.[0]).toBe(expected.id);
});

it("does not show a result for a process belonging to another dataset", () => {
  reportedDataset = asDatasetId("another-dataset");
  const onStatusChange = vi.fn();
  render(
    <MetadataWorkflowProgress
      datasetId={expected.id}
      job={{ id: asProcessInstanceId("prototype-process"), expected }}
      onStatusChange={onStatusChange}
    />,
  );
  expect(
    screen.getByText("We couldn't verify the update reference"),
  ).toBeVisible();
  expect(screen.queryByText("Metadata processing complete")).toBeNull();
  expect(readMetadata).not.toHaveBeenCalled();
  expect(onStatusChange).toHaveBeenLastCalledWith("unavailable");
});
