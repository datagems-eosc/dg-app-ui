"use client";

import { useEffect, useRef, useState } from "react";
import { ProcessingProgress } from "@/components/DatasetOnboarding/ProcessingProgress";
import { headlineOf } from "@/components/DatasetOnboarding/presentation";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { useApi } from "@/hooks/useApi";
import type { DatasetOnboardingRouteController } from "@/hooks/useDatasetOnboardingRoute";
import type { MetadataWorkflowJob } from "@/hooks/useMetadataWorkflowJob";
import { matchesMetadataUpdate } from "@/lib/datasetMetadata/form";
import { isMetadataUpdate } from "@/lib/datasetMetadata/gateway";
import type { ProcessingState, StageView } from "@/lib/datasetOnboarding/types";

const metadataSteps = new Map([
  [
    "DatasetDmmMetadataUpdate",
    {
      label: "Save dataset metadata",
      failure:
        "There was a problem on our end. We couldn't confirm whether your changes were saved. Please try again later.",
    },
  ],
  [
    "DatasetCddMetadataUpdate",
    {
      label: "Refresh the search index",
      failure: "Search results may still show the previous values.",
    },
  ],
  [
    "DatasetPackagingMetadataUpdate",
    {
      label: "Update dataset packaging",
      failure:
        "The downloadable package may still contain the previous metadata.",
    },
  ],
  [
    "DatasetRecommenderMetadataUpdate",
    {
      label: "Update recommendations",
      failure: "Recommendations may still use the previous metadata.",
    },
  ],
  [
    "DatasetLinkingMetadataUpdate",
    {
      label: "Update dataset linking",
      failure: "Dataset links may still reflect the previous metadata.",
    },
  ],
]);

function metadataStage(stage: StageView, failed: boolean): StageView {
  if (failed && stage.state === "pending")
    return { ...stage, state: "not-run" };
  if (!failed && stage.state === "not-run")
    return { ...stage, state: "pending" };
  return stage;
}

function failureMessage(stages: readonly StageView[]) {
  const failed = stages.find((stage) => stage.state === "failed")?.kind;
  const saved = stages.some(
    (stage) =>
      stage.state === "succeeded" &&
      stage.kind?.kind === "known" &&
      stage.kind.name === "DatasetDmmMetadataUpdate",
  );
  const cause =
    (failed?.kind === "known" && metadataSteps.get(failed.name)?.failure) ||
    "Some services may still be using the previous metadata.";
  const prefix = saved ? "Your metadata was saved. " : "";
  return prefix + cause;
}

function metadataHeadline(
  state: ProcessingState,
  stages: readonly StageView[],
) {
  const headline = headlineOf(state);
  if (state === "running" || state === "pending") {
    return {
      ...headline,
      title: "Updating dataset metadata",
      body: "This update continues in the background.",
    };
  }
  if (state === "failed") {
    return {
      ...headline,
      title: "Metadata update incomplete",
      body: failureMessage(stages),
    };
  }
  if (state === "succeeded") return { ...headline, title: "Update complete" };
  return headline;
}

export function MetadataWorkflowProgress({
  job,
  datasetId,
  workflow,
  onDone,
  onEditAfterFailure,
  onVerified,
}: {
  job: MetadataWorkflowJob;
  datasetId: string;
  workflow: DatasetOnboardingRouteController;
  onDone?: () => void;
  onVerified?: () => void;
  onEditAfterFailure: () => void;
}) {
  const readMetadata = useApi().datasetMetadata.read;
  const expected = job.submission?.update;
  const [verification, setVerification] = useState<
    "checking" | "verified" | "unconfirmed"
  >("checking");
  const [verificationAttempt, setVerificationAttempt] = useState(0);
  const progress = useRef<HTMLElement>(null);
  const completed = workflow.view.processing === "succeeded";
  const matchingDataset =
    !!workflow.snapshot && isMetadataUpdate(workflow.snapshot, datasetId);
  const processing = workflow.view.processing;

  useEffect(() => {
    progress.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!completed) return;
    if (!matchingDataset) {
      setVerification("unconfirmed");
      return;
    }
    const controller = new AbortController();
    setVerification("checking");
    void readMetadata(datasetId, controller.signal).then(
      (metadata) => {
        if (controller.signal.aborted) return;
        const verified =
          metadata && (!expected || matchesMetadataUpdate(metadata, expected));
        setVerification(verified ? "verified" : "unconfirmed");
        if (verified) onVerified?.();
      },
      () => {
        if (!controller.signal.aborted) setVerification("unconfirmed");
      },
    );
    return () => controller.abort();
  }, [
    completed,
    datasetId,
    expected,
    matchingDataset,
    readMetadata,
    verificationAttempt,
    onVerified,
  ]);

  if (workflow.snapshot && !matchingDataset) {
    return (
      <>
        <Notice
          tone="problem"
          title="We couldn't verify the update reference"
        />
        {onDone && (
          <Button type="button" onClick={onDone}>
            Dismiss progress
          </Button>
        )}
      </>
    );
  }

  const failed = processing === "failed";
  const canEditAfterFailure = failed && matchingDataset;
  const canCheckMetadata =
    completed &&
    matchingDataset &&
    (verification === "unconfirmed" ||
      (verification === "checking" && verificationAttempt > 0));
  const missingReference = workflow.stopReason === "reference-unavailable";
  const canDismiss =
    failed || missingReference || workflow.stopReason === "access-denied";
  const canFinish =
    onDone && (canDismiss || (completed && verification !== "checking"));

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <section
        ref={progress}
        tabIndex={-1}
        aria-label="Metadata update status"
        className="min-h-0 overflow-y-auto overscroll-contain p-px focus:outline-none"
      >
        <ProcessingProgress
          view={{
            ...workflow.view,
            stages: workflow.view.stages.map((stage) =>
              metadataStage(stage, failed),
            ),
            unmatchedSteps: workflow.view.unmatchedSteps.map((stage) =>
              metadataStage(stage, failed),
            ),
          }}
          read={{
            phase: workflow.phase,
            failure: workflow.lastFailure,
            reference: workflow.reference,
            session:
              workflow.auth === "available" || workflow.auth === "loading"
                ? "available"
                : "unavailable",
            reading: workflow.reading,
          }}
          onCheckAgain={completed || failed ? undefined : workflow.checkAgain}
          onRetryConfiguration={workflow.retryConfiguration}
          getHeadline={(state) =>
            metadataHeadline(state, [
              ...workflow.view.stages,
              ...workflow.view.unmatchedSteps,
            ])
          }
          getStageLabel={(stage) =>
            (stage.kind?.kind === "known" &&
              metadataSteps.get(stage.kind.name)?.label) ||
            "Processing step"
          }
          stageHeading="h3"
          compact
        />
        {completed && (
          <div className="mt-3" aria-live="polite">
            {verification === "checking" ? (
              <Notice tone="neutral" title="Checking saved metadata" active />
            ) : verification === "verified" ? (
              <Notice
                tone="success"
                title={
                  expected
                    ? "Dataset metadata verified"
                    : "Dataset metadata refreshed"
                }
              />
            ) : (
              <Notice
                tone="caution"
                title="We couldn't verify the saved metadata"
              />
            )}
          </div>
        )}
      </section>
      {(canEditAfterFailure || canCheckMetadata || canFinish) && (
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          {canEditAfterFailure && (
            <Button
              type="button"
              variant="outline"
              onClick={onEditAfterFailure}
            >
              Edit metadata
            </Button>
          )}
          {canCheckMetadata && (
            <Button
              type="button"
              variant="outline"
              disabled={verification === "checking"}
              onClick={() => setVerificationAttempt((attempt) => attempt + 1)}
            >
              Check saved metadata
            </Button>
          )}
          {canFinish && (
            <Button type="button" onClick={onDone}>
              {canDismiss ? "Dismiss progress" : "Done"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
