"use client";

import { useEffect, useRef, useState } from "react";
import { ProcessingProgress } from "@/components/DatasetOnboarding/ProcessingProgress";
import { headlineOf } from "@/components/DatasetOnboarding/presentation";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Notice";
import { useApi } from "@/hooks/useApi";
import { useDatasetOnboardingRoute } from "@/hooks/useDatasetOnboardingRoute";
import type { MetadataWorkflowJob } from "@/hooks/useMetadataWorkflowJob";
import { matchesMetadataUpdate } from "@/lib/datasetMetadata/form";
import type { ProcessingState, StageView } from "@/lib/datasetOnboarding/types";

export type MetadataWorkflowStatus =
  | "submitted"
  | "in-progress"
  | "failed"
  | "succeeded"
  | "unavailable";

const stageLabels = new Map([
  ["update_moma", "Save dataset metadata"],
  ["update_cdd_profile", "Update dataset profile"],
  ["update_cdd", "Refresh the search index"],
  ["update_packaging", "Update dataset packaging"],
  ["update_recommender", "Update recommendations"],
  ["update_linking", "Update dataset linking"],
]);

const metadataStage = (stage: StageView): StageView =>
  stage.state === "not-run" ? { ...stage, state: "pending" } : stage;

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
  if (state === "succeeded")
    return { ...headline, title: "Metadata processing complete" };
  return headline;
}

export function MetadataWorkflowProgress({
  job,
  datasetId,
  onDone,
  onStatusChange,
}: {
  job: MetadataWorkflowJob;
  datasetId: string;
  onDone?: () => void;
  onStatusChange?: (status: MetadataWorkflowStatus) => void;
}) {
  const workflow = useDatasetOnboardingRoute({
    processInstanceIdParam: job.id,
    storage: null,
  });
  const readMetadata = useApi().datasetMetadata.read;
  const [verification, setVerification] = useState<
    "checking" | "verified" | "unconfirmed"
  >("checking");
  const [verificationAttempt, setVerificationAttempt] = useState(0);
  const progress = useRef<HTMLDivElement>(null);
  const completed = workflow.view.processing === "succeeded";
  const reportedDataset = workflow.snapshot?.datasetId;
  const matchingDataset =
    reportedDataset?.toLowerCase() === datasetId.toLowerCase();
  const processing = workflow.view.processing;

  useEffect(() => {
    progress.current?.focus();
  }, []);

  useEffect(() => {
    if (reportedDataset && !matchingDataset) {
      onStatusChange?.("unavailable");
    } else if (processing === "succeeded" || processing === "failed") {
      onStatusChange?.(processing);
    } else if (
      workflow.stopReason === "access-denied" ||
      workflow.stopReason === "reference-unavailable"
    ) {
      onStatusChange?.("unavailable");
    } else if (processing === "running" || processing === "pending") {
      onStatusChange?.("in-progress");
    }
  }, [
    matchingDataset,
    onStatusChange,
    processing,
    reportedDataset,
    workflow.stopReason,
  ]);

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
          metadata &&
            (!job.expected || matchesMetadataUpdate(metadata, job.expected))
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
    job.expected,
    matchingDataset,
    readMetadata,
    verificationAttempt,
  ]);

  if (reportedDataset && !matchingDataset) {
    return (
      <Notice tone="problem" title="We couldn't verify the update reference" />
    );
  }

  return (
    <div
      ref={progress}
      tabIndex={-1}
      className="min-h-0 overflow-y-auto overscroll-contain p-px"
    >
      <ProcessingProgress
        view={{
          ...workflow.view,
          stages: workflow.view.stages.map(metadataStage),
          unmatchedSteps: workflow.view.unmatchedSteps.map(metadataStage),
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
        onCheckAgain={workflow.checkAgain}
        onRetryConfiguration={workflow.retryConfiguration}
        getHeadline={metadataHeadline}
        getStageLabel={(stage) =>
          stageLabels.get(stage.taskId ?? "") ?? "Processing step"
        }
        stageHeading="h3"
      />
      {completed && (
        <div className="mt-4 flex flex-col gap-3" aria-live="polite">
          {verification === "checking" ? (
            <Notice tone="neutral" title="Checking saved metadata" active />
          ) : verification === "verified" ? (
            <Notice
              tone="success"
              title={
                job.expected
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
          <div className="flex flex-wrap justify-end gap-3">
            {matchingDataset &&
              (verification === "unconfirmed" ||
                (verification === "checking" && verificationAttempt > 0)) && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={verification === "checking"}
                  onClick={() =>
                    setVerificationAttempt((attempt) => attempt + 1)
                  }
                >
                  Check saved metadata
                </Button>
              )}
            {onDone && verification !== "checking" && (
              <Button type="button" onClick={onDone}>
                Done
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
