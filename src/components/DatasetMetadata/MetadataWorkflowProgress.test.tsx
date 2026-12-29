import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import {
  pendingRunningView,
  succeededReadableView,
} from "@/components/DatasetOnboarding/fixtures";
import type { DatasetOnboardingRouteController } from "@/hooks/useDatasetOnboardingRoute";
import {
  asDatasetId,
  asProcessDefinitionId,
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
  country: ["PL"],
  language: [],
  url: "",
  citeAs: "",
};
const submission = {
  baseline: {
    ...expected,
    permissions: ["editdataset"],
  },
  update: expected,
};
const readMetadata = vi.fn();
const checkAgain = vi.fn();
let processView = succeededReadableView;
let reportedDataset = asDatasetId(expected.id);

beforeEach(() => {
  readMetadata.mockReset();
  checkAgain.mockReset();
  processView = succeededReadableView;
  reportedDataset = asDatasetId(expected.id);
});

vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({ datasetMetadata: { read: readMetadata } }),
}));

const processInstanceId = asProcessInstanceId("metadata-process");
const workflow = (): DatasetOnboardingRouteController => ({
  status: "monitoring",
  auth: "available",
  reference: "valid",
  scope: null,
  processInstanceId,
  view: processView,
  snapshot: {
    processInstanceId,
    status: { kind: "known", code: 2, name: "Succeeded" },
    datasetId: reportedDataset,
    processDefinitionId: asProcessDefinitionId(
      "40bafc09-ffdd-4b21-a11d-adc2f886fcf7",
    ),
  },
  config: null,
  configurationUnavailable: false,
  connection: "fresh",
  phase: "stopped",
  lastFailure: null,
  reading: false,
  sharingNeedsReconciliation: false,
  checkAgain,
  retryConfiguration: vi.fn(),
});

it("labels known Gateway tasks and preserves an unknown wire status", () => {
  processView = {
    ...succeededReadableView,
    stages: [
      {
        stepDefinitionId: asStepDefinitionId("metadata-search"),
        kind: { kind: "known", code: 7, name: "DatasetCddMetadataUpdate" },
        state: "unknown",
        statusCode: 99,
      },
    ],
  } satisfies OnboardingView;
  readMetadata.mockResolvedValue(expected);
  render(
    <MetadataWorkflowProgress
      datasetId={expected.id}
      workflow={workflow()}
      onEditAfterFailure={vi.fn()}
      job={{ id: asProcessInstanceId("prototype-process"), submission }}
      onDone={vi.fn()}
    />,
  );
  expect(screen.getByText("Refresh the search index")).toBeInTheDocument();
  expect(
    screen.getByText("Status unavailable", { exact: true }),
  ).toBeInTheDocument();
});

it("keeps the edit action outside the scrollable status after a failed update", async () => {
  processView = {
    ...succeededReadableView,
    processing: "failed",
    stages: [
      {
        stepDefinitionId: asStepDefinitionId("metadata-search"),
        kind: { kind: "unknown", code: 102 },
        state: "pending",
      },
    ],
  };
  const onEditAfterFailure = vi.fn();
  const onDone = vi.fn();
  render(
    <MetadataWorkflowProgress
      datasetId={expected.id}
      workflow={workflow()}
      job={{ id: asProcessInstanceId("failed-process"), submission }}
      onEditAfterFailure={onEditAfterFailure}
      onDone={onDone}
    />,
  );
  const status = screen.getByRole("region", { name: "Metadata update status" });
  expect(status).toContainElement(
    screen.getByRole("heading", { name: "Processing steps" }),
  );
  expect(status).not.toContainElement(
    screen.getByRole("button", { name: "Edit metadata" }),
  );
  expect(screen.getByText("Not run", { exact: true })).toBeVisible();
  expect(screen.queryByText("Waiting to start", { exact: true })).toBeNull();
  await userEvent.click(
    screen.getByRole("button", { name: "Dismiss progress" }),
  );
  expect(onDone).toHaveBeenCalledOnce();
});

it("offers a status refresh until the process reports a terminal failure", async () => {
  processView = pendingRunningView;
  const props = {
    datasetId: expected.id,
    job: { id: asProcessInstanceId("update-process"), expected },
    onEditAfterFailure: vi.fn(),
  };
  const { rerender } = render(
    <MetadataWorkflowProgress {...props} workflow={workflow()} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Refresh status" }));
  expect(checkAgain).toHaveBeenCalledOnce();

  processView = { ...processView, processing: "failed" };
  rerender(<MetadataWorkflowProgress {...props} workflow={workflow()} />);

  expect(screen.queryByRole("button", { name: "Refresh status" })).toBeNull();
  expect(screen.getByRole("button", { name: "Edit metadata" })).toBeVisible();
});

it("rechecks saved metadata after a failed read without losing completed progress", async () => {
  const refreshed = vi.fn();
  readMetadata.mockRejectedValueOnce(new Error("Temporary read failure"));
  readMetadata.mockResolvedValueOnce(expected);

  render(
    <MetadataWorkflowProgress
      datasetId={expected.id}
      workflow={workflow()}
      onEditAfterFailure={vi.fn()}
      job={{ id: asProcessInstanceId("prototype-process"), submission }}
      onVerified={refreshed}
      onDone={vi.fn()}
    />,
  );
  expect(
    await screen.findByText("We couldn't verify the saved metadata"),
  ).toBeInTheDocument();
  expect(screen.getByText("Update complete")).toBeInTheDocument();

  await userEvent.click(
    screen.getByRole("button", { name: "Check saved metadata" }),
  );

  expect(
    await screen.findByText("Dataset metadata verified"),
  ).toBeInTheDocument();
  expect(refreshed).toHaveBeenCalledOnce();
  expect(readMetadata).toHaveBeenCalledTimes(2);
  expect(readMetadata.mock.calls[1]?.[0]).toBe(expected.id);
});

it("does not show a result for a process belonging to another dataset", async () => {
  const dismiss = vi.fn();
  reportedDataset = asDatasetId("another-dataset");
  render(
    <MetadataWorkflowProgress
      onDone={dismiss}
      datasetId={expected.id}
      workflow={workflow()}
      onEditAfterFailure={vi.fn()}
      job={{ id: asProcessInstanceId("prototype-process"), submission }}
    />,
  );
  expect(
    screen.getByText("We couldn't verify the update reference"),
  ).toBeVisible();
  expect(screen.queryByText("Update complete")).toBeNull();
  expect(readMetadata).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole("button", { name: "Dismiss progress" }),
  );
  expect(dismiss).toHaveBeenCalledOnce();
});

it("explains a search failure after the metadata was saved", () => {
  processView = {
    ...succeededReadableView,
    processing: "failed",
    stages: [
      {
        stepDefinitionId: asStepDefinitionId("save"),
        kind: { kind: "known", code: 6, name: "DatasetDmmMetadataUpdate" },
        state: "succeeded",
      },
      {
        stepDefinitionId: asStepDefinitionId("search"),
        kind: { kind: "known", code: 7, name: "DatasetCddMetadataUpdate" },
        state: "failed",
      },
    ],
  };
  render(
    <MetadataWorkflowProgress
      datasetId={expected.id}
      workflow={workflow()}
      onEditAfterFailure={vi.fn()}
      job={{ id: processInstanceId, submission }}
    />,
  );
  expect(
    screen.getByText(
      "Your metadata was saved. Search results may still show the previous values.",
    ),
  ).toBeVisible();
});

it.each([
  [
    6,
    "DatasetDmmMetadataUpdate",
    "There was a problem on our end. We couldn't confirm whether your changes were saved. Please try again later.",
  ],
  [
    8,
    "DatasetPackagingMetadataUpdate",
    "The downloadable package may still contain the previous metadata.",
  ],
  [
    9,
    "DatasetRecommenderMetadataUpdate",
    "Recommendations may still use the previous metadata.",
  ],
  [
    10,
    "DatasetLinkingMetadataUpdate",
    "Dataset links may still reflect the previous metadata.",
  ],
] as const)("explains a failure at step %i", (code, name, message) => {
  processView = {
    ...succeededReadableView,
    processing: "failed",
    stages: [
      {
        stepDefinitionId: asStepDefinitionId("step"),
        kind: { kind: "known", code, name },
        state: "failed",
      },
    ],
  };
  render(
    <MetadataWorkflowProgress
      datasetId={expected.id}
      workflow={workflow()}
      onEditAfterFailure={vi.fn()}
      job={{ id: processInstanceId, submission }}
    />,
  );
  expect(screen.getByText(message)).toBeVisible();
  expect(screen.queryByText(/Your metadata was saved/)).toBeNull();
});

it("rejects a failed onboarding reference for the same dataset", () => {
  processView = { ...processView, processing: "failed" };
  const other = workflow();
  if (!other.snapshot) throw new Error("Missing snapshot");
  render(
    <MetadataWorkflowProgress
      datasetId={expected.id}
      job={{ id: processInstanceId }}
      workflow={{
        ...other,
        snapshot: {
          ...other.snapshot,
          processDefinitionId: asProcessDefinitionId("another-process"),
        },
      }}
      onEditAfterFailure={vi.fn()}
      onDone={vi.fn()}
    />,
  );
  expect(screen.queryByRole("button", { name: "Edit metadata" })).toBeNull();
  expect(
    screen.getByText("We couldn't verify the update reference"),
  ).toBeVisible();
});
