"use client";

// clsx preserves the project typography classes when combined with text colours.
import { clsx } from "clsx";
import { RefreshCw } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { InlineNotice, Notice } from "@/components/ui/Notice";
import { Tooltip } from "@/components/ui/Tooltip";
import type {
  NoticeCode,
  OnboardingView,
  StageView,
} from "@/lib/datasetOnboarding/types";
import {
  announcementOf,
  type HeadlineCopy,
  headlineOf,
  type NoticeCopy,
  noticeCopyOf,
  type ProcessingReadState,
  readNoticeCopyOf,
  readNoticeOf,
  staleBodyOf,
  updateStatusOf,
  updateStatusTextOf,
} from "./presentation";
import { StageList } from "./StageList";

/**
 * Whether the page can be kept current, and whether the process says more than
 * its headline. Shown directly below the headline, because it explains why the
 * content below it may be out of date.
 */
const READ_HEALTH_NOTICES: readonly NoticeCode[] = [
  "connection-stale",
  "connection-unavailable",
  "connection-forbidden",
  "dmm-ready-while-incomplete",
];

/** Facts about the steps list, shown inside the steps panel. */
const STEP_NOTICES: readonly NoticeCode[] = [
  "configuration-unavailable",
  "configuration-mismatch",
  "configuration-duplicate",
  "step-details-unavailable",
];

const CONNECTION_PROBLEMS: readonly NoticeCode[] = [
  "connection-stale",
  "connection-unavailable",
  "connection-forbidden",
];

interface ProcessingProgressProps {
  readonly view: Pick<
    OnboardingView,
    "processing" | "notices" | "actions" | "stages" | "unmatchedSteps"
  >;
  readonly read?: ProcessingReadState;
  readonly onCheckAgain?: () => void;
  readonly onRetryConfiguration?: () => void;
  readonly getHeadline?: typeof headlineOf;
  readonly getStageLabel?: (stage: StageView) => string | undefined;
  readonly compact?: boolean;
  readonly stageHeading?: "h2" | "h3";
}

export function ProcessingProgress({
  view,
  read = {},
  onCheckAgain,
  onRetryConfiguration,
  getHeadline = headlineOf,
  getStageLabel,
  compact = false,
  stageHeading: StageHeading = "h2",
}: ProcessingProgressProps) {
  const sectionId = useId();
  const stagesHeadingId = `${sectionId}-stages`;
  const unmatchedHeadingId = `${sectionId}-unmatched`;
  const updateStatusId = `${sectionId}-update-status`;

  const codes = new Set(view.notices.map((notice) => notice.code));
  const present = (code: NoticeCode) => codes.has(code);
  const forbiddenConnection = present("connection-forbidden");
  const readNotice = readNoticeOf(read, forbiddenConnection);

  // Before a first snapshot there is nothing to show but the read itself. When
  // that read is not going anywhere, say so — an indefinite spinner over a
  // stopped read is the one state that tells the user nothing at all.
  const promotableNotice: NoticeCode | null =
    readNotice !== null
      ? null
      : forbiddenConnection
        ? "connection-forbidden"
        : present("connection-unavailable")
          ? "connection-unavailable"
          : null;

  const stalledCopy: NoticeCopy | null =
    readNotice !== null
      ? readNoticeCopyOf(readNotice)
      : promotableNotice !== null
        ? noticeCopyOf(promotableNotice)
        : null;

  const promoted = view.processing === "loading" && stalledCopy !== null;
  const headline: HeadlineCopy = promoted
    ? { ...stalledCopy, active: false }
    : getHeadline(view.processing);

  const readHealthNotices = READ_HEALTH_NOTICES.filter(
    (code) => present(code) && !(promoted && code === promotableNotice),
  );
  const stepNotices = STEP_NOTICES.filter(present);
  const hasConnectionProblem = CONNECTION_PROBLEMS.some(present);
  // `status-inconsistent` / `status-unknown` are carried in full by the
  // headline of the matching processing state, and `unmatched-steps` is the
  // helper of its own section, so none of them becomes a second banner.

  // --- actions -----------------------------------------------------------
  const referenceInvalid = read.reference === "invalid";
  const modelOffersCheck = view.actions.some((a) => a.code === "check-again");
  // The accepted hook keeps its check callback available before a first
  // snapshot, so a sanitized read failure may expose it. It never manufactures
  // a dataset action, and a missing session has nothing to re-read.
  const fallbackOffersCheck =
    view.processing === "loading" &&
    readNotice !== null &&
    readNotice !== "read-session-unavailable" &&
    readNotice !== "read-reference-invalid";

  const showRefresh =
    onCheckAgain !== undefined &&
    !referenceInvalid &&
    (modelOffersCheck || fallbackOffersCheck);

  const showReloadSteps =
    onRetryConfiguration !== undefined && present("configuration-unavailable");

  // The steps panel carries the refresh control, so it exists whenever there
  // is a snapshot to keep current, even if no step could be placed in it.
  const showStepsPanel = view.processing !== "loading";

  const updateStatus = updateStatusOf(read, hasConnectionProblem);
  const updateStatusText = updateStatusTextOf(updateStatus);
  const updating = updateStatus === "updating";

  // --- announcement ------------------------------------------------------
  const readHealth =
    readNotice !== null
      ? readNotice
      : forbiddenConnection
        ? "forbidden"
        : present("connection-unavailable")
          ? "unavailable"
          : present("connection-stale")
            ? read.phase === "stopped"
              ? "stale-stopped"
              : "stale"
            : "ok";

  const announcement = useMemo(
    () => announcementOf(view.processing, readHealth, getHeadline),
    [view.processing, readHealth, getHeadline],
  );

  const [announced, setAnnounced] = useState("");
  const lastKeyRef = useRef<string | null>(null);

  useEffect(() => {
    // Mount is not a transition, and an equivalent poll is not either. Only a
    // genuine change in outcome or read health reaches the live region, so a
    // long run does not re-announce itself every few seconds. Background
    // requests ("Updating…") are deliberately never announced.
    if (lastKeyRef.current === null) {
      lastKeyRef.current = announcement.key;
      return;
    }
    if (lastKeyRef.current === announcement.key) return;
    lastKeyRef.current = announcement.key;
    setAnnounced(announcement.text);
  }, [announcement]);

  const refreshButton =
    showRefresh && view.processing !== "succeeded" ? (
      <Tooltip
        content="Refresh status"
        position="top"
        className="flex shrink-0"
      >
        {/* Stays enabled while a read runs: the hooks already coalesce a
          request with the one in flight, so guarding here would only change
          which reads a click is allowed to ask for. Focus never moves. */}
        <button
          type="button"
          onClick={onCheckAgain}
          aria-label="Refresh status"
          {...(updateStatusText === ""
            ? {}
            : { "aria-describedby": updateStatusId })}
          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-sm bg-white transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <RefreshCw
            className={clsx(
              "h-5 w-5 text-icon",
              updating && "animate-spin motion-reduce:animate-none",
            )}
            aria-hidden="true"
          />
        </button>
      </Tooltip>
    ) : null;

  return (
    <div className={clsx("flex flex-col", compact ? "gap-3" : "gap-6")}>
      {/* Polite and atomic: a transition is read once, in full, and never
          interrupts what the user is doing. */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {announced}
      </div>

      <Notice
        tone={headline.tone}
        title={headline.title}
        body={headline.body}
        // A spinner must not suggest progress we cannot currently observe.
        active={headline.active && !hasConnectionProblem}
        emphasis
        wrap="words"
        actions={
          !showStepsPanel && showRefresh ? (
            <Button type="button" variant="outline" onClick={onCheckAgain}>
              Refresh status
            </Button>
          ) : undefined
        }
      />

      {readHealthNotices.length === 0 &&
      (readNotice === null || promoted) ? null : (
        <div className="flex flex-col gap-3">
          {readHealthNotices.map((code) => {
            const copy = noticeCopyOf(code);
            return (
              <Notice
                key={code}
                {...copy}
                wrap="words"
                body={
                  code === "connection-stale"
                    ? staleBodyOf(read.phase)
                    : copy.body
                }
              />
            );
          })}
          {readNotice === null || promoted ? null : (
            <Notice {...readNoticeCopyOf(readNotice)} wrap="words" />
          )}
        </div>
      )}

      {showStepsPanel ? (
        <section
          aria-labelledby={stagesHeadingId}
          className={clsx(
            "rounded-xl border border-slate-200 bg-white p-4",
            !compact && "sm:p-5",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <StageHeading
              id={stagesHeadingId}
              className="text-body-16-semibold text-gray-750"
            >
              Processing steps
            </StageHeading>
            {updateStatusText === "" && refreshButton === null ? null : (
              <div className="flex min-w-0 items-center gap-2">
                {updateStatusText === "" ? null : (
                  <span
                    id={updateStatusId}
                    className={clsx(
                      "text-body-14-regular",
                      updateStatus === "retrying" || updateStatus === "stopped"
                        ? "text-amber-800"
                        : "text-gray-650",
                    )}
                  >
                    {updateStatusText}
                  </span>
                )}
                {refreshButton}
              </div>
            )}
          </div>
          {stepNotices.length === 0 ? null : (
            <div className="mt-3 flex flex-col gap-2">
              {stepNotices.map((code) => (
                <InlineNotice
                  key={code}
                  {...noticeCopyOf(code)}
                  actions={
                    code === "configuration-unavailable" && showReloadSteps ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onRetryConfiguration}
                      >
                        Reload steps
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </div>
          )}
          {view.stages.length === 0 ? null : (
            <div className="mt-4">
              <StageList
                stages={view.stages}
                compact={compact}
                labelledBy={stagesHeadingId}
                getLabel={getStageLabel}
              />
            </div>
          )}
        </section>
      ) : null}

      {view.unmatchedSteps.length === 0 ? null : (
        <section
          aria-labelledby={unmatchedHeadingId}
          className={clsx(
            "rounded-xl border border-slate-200 bg-white p-4",
            !compact && "sm:p-5",
          )}
        >
          <StageHeading
            id={unmatchedHeadingId}
            className="text-body-16-semibold text-gray-750"
          >
            Additional processing steps
          </StageHeading>
          <p className="mt-1 text-body-14-regular text-gray-650">
            {noticeCopyOf("unmatched-steps").title}
          </p>
          <div className="mt-4">
            <StageList
              stages={view.unmatchedSteps}
              compact={compact}
              variant="unmatched"
              labelledBy={unmatchedHeadingId}
              getLabel={getStageLabel}
            />
          </div>
        </section>
      )}
    </div>
  );
}
