"use client";

import { Button } from "@/components/ui/Button";
import { InlineNotice, Notice } from "@/components/ui/Notice";
import { hasNotice } from "@/lib/datasetOnboarding/model";
import type {
  DatasetId,
  OnboardingView,
  PermittedAction,
} from "@/lib/datasetOnboarding/types";
import { ProcessingProgress } from "./ProcessingProgress";
import {
  type NoticeCopy,
  noticeCopyOf,
  type ProcessingReadState,
  RECOVERY_NOTICE,
} from "./presentation";

export const PROCESSING_HEADING_ID = "dataset-processing-heading";

export interface ProcessingViewProps {
  /** The accepted model's output. The single source of status and actions. */
  readonly view: OnboardingView;
  /**
   * A dataset title the caller already holds safely. Never looked up here, and
   * never treated as evidence that the dataset exists or can be opened.
   */
  readonly datasetTitle?: string;
  /** How the read itself is going. Derived from the controller, not owned. */
  readonly read?: ProcessingReadState;
  /** The accepted same-tab recovery marker. A reminder, never a grant. */
  readonly sharingNeedsReconciliation?: boolean;
  /**
   * Read-only re-read of the status and, when in scope, dataset access. Shown
   * as the steps header's Refresh status control. Absent callback means no
   * control at all.
   */
  readonly onCheckAgain?: () => void;
  /**
   * Read-only configuration re-read ("Reload steps"). Separate from the status
   * read, and never reported by the automatic-update status.
   */
  readonly onRetryConfiguration?: () => void;
  /** Navigation only, and only with the model's validated dataset id. */
  readonly onViewDataset?: (datasetId: DatasetId) => void;
  /** Overridable so a page can move focus here after route navigation. */
  readonly headingId?: string;
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export function ProcessingView({
  view,
  datasetTitle,
  read = {},
  sharingNeedsReconciliation = false,
  onCheckAgain,
  onRetryConfiguration,
  onViewDataset,
  headingId = PROCESSING_HEADING_ID,
}: ProcessingViewProps) {
  const availabilityUnconfirmed = hasNotice(view, "availability-unconfirmed");
  const checkingAccess = read.checkingAccess === true;
  const availabilityCopy: NoticeCopy | null = hasNotice(
    view,
    "availability-denied",
  )
    ? noticeCopyOf("availability-denied")
    : availabilityUnconfirmed
      ? checkingAccess
        ? { tone: "neutral", title: "Checking dataset access…" }
        : noticeCopyOf("availability-unconfirmed")
      : null;
  const viewDatasetId = view.actions.find(
    (action): action is PermittedAction & { datasetId: DatasetId } =>
      action.code === "view-dataset" && action.datasetId !== undefined,
  )?.datasetId;
  const showViewDataset =
    onViewDataset !== undefined && viewDatasetId !== undefined;
  const showLocalCheck =
    availabilityUnconfirmed &&
    !checkingAccess &&
    onCheckAgain !== undefined &&
    read.reference !== "invalid" &&
    view.actions.some((action) => action.code === "check-again");
  const sharingCopy = hasNotice(view, "sharing-failed")
    ? noticeCopyOf("sharing-failed")
    : hasNotice(view, "sharing-unconfirmed") || sharingNeedsReconciliation
      ? RECOVERY_NOTICE
      : null;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-6">
      <header>
        {/* `text-H2-32-semibold` is a hand-written class in globals.css and
            already carries its own 24px -> 32px breakpoint, so it is used
            alone. The `text-H2-24-semibold sm:text-H2-32-semibold` idiom used
            elsewhere in the app cannot work: Tailwind generates no variant for
            a class it does not own, so the `sm:` half compiles to nothing and
            the heading stays 24px at every width. See the handback. */}
        {/* `tabIndex={-1}` is a passive seam for task 5.3: it makes the heading
            a valid target for `element.focus()` after route navigation without
            putting it in the tab order. Nothing here focuses it — the view
            still takes no focus on mount, wherever it is mounted; the page
            decides when navigation warrants moving focus. */}
        <h1
          id={headingId}
          tabIndex={-1}
          className="text-H2-32-semibold text-gray-750"
        >
          Dataset processing
        </h1>
        {datasetTitle === undefined ? null : (
          <p className="mt-2 break-words text-body-16-regular text-gray-650">
            {datasetTitle}
          </p>
        )}
      </header>
      <ProcessingProgress
        view={view}
        read={read}
        onCheckAgain={onCheckAgain}
        onRetryConfiguration={onRetryConfiguration}
      />
      {availabilityCopy !== null || showViewDataset ? (
        <div className="flex flex-col gap-3">
          {availabilityCopy !== null && (
            <InlineNotice {...availabilityCopy} active={checkingAccess} />
          )}
          {showLocalCheck || showViewDataset ? (
            <div className="flex flex-wrap gap-3">
              {showViewDataset && (
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => onViewDataset(viewDatasetId)}
                >
                  View dataset
                </Button>
              )}
              {showLocalCheck && (
                <Button type="button" variant="outline" onClick={onCheckAgain}>
                  Check again
                </Button>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
      {sharingCopy !== null && <Notice {...sharingCopy} wrap="words" />}
    </section>
  );
}

export default ProcessingView;
