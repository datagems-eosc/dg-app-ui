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
import type { ProcessingState, StageView } from "@/lib/datasetOnboarding/types";

const stageLabels = new Map([
  ["DatasetDmmMetadataUpdate", "Save dataset metadata"],
  ["DatasetCddMetadataUpdate", "Refresh the search index"],
  ["DatasetPackagingMetadataUpdate", "Update dataset packaging"],
  ["DatasetRecommenderMetadataUpdate", "Update recommendations"],
  ["DatasetLinkingMetadataUpdate", "Update dataset linking"],
]);

function metadataStage(stage: StageView, failed: boolean): StageView {
  if (failed && stage.state === "pending")
    return { ...stage, state: "not-run" };
  if (!failed && stage.state === "not-run")
    return { ...stage, state: "pending" };
  return stage;
}

function metadataHeadline(state: ProcessingState) {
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
      body: "Some services may still be using the previous metadata.",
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
}: {
  job: MetadataWorkflowJob;
  datasetId: string;
  workflow: DatasetOnboardingRouteController;
  onDone?: () => void;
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
  const reportedDataset = workflow.snapshot?.datasetId;
  const matchingDataset =
    reportedDataset?.toLowerCase() === datasetId.toLowerCase();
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
        setVerification(
          metadata && (!expected || matchesMetadataUpdate(metadata, expected))
            ? "verified"
            : "unconfirmed",
        );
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
  ]);

  if (reportedDataset && !matchingDataset) {
    return (
      <Notice tone="problem" title="We couldn't verify the update reference" />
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
  const canDismiss = failed || missingReference;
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
          getHeadline={metadataHeadline}
          getStageLabel={(stage) =>
            (stage.kind?.kind === "known" &&
              stageLabels.get(stage.kind.name)) ||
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
            <Button type="button" onClick={onEditAfterFailure}>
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
