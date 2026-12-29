"use client";

import { Button } from "@ui/Button";
import { Chip } from "@ui/Chip";
import { ConfirmationModal } from "@ui/ConfirmationModal";
import { Eye, Pencil, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import EditDatasetForm from "@/components/AddDatasetForm/EditDatasetForm";
import { MetadataWorkflowProgress } from "@/components/DatasetMetadata/MetadataWorkflowProgress";
import { useApi } from "@/hooks/useApi";
import {
  type DatasetOnboardingRouteController,
  useDatasetOnboardingRoute,
} from "@/hooks/useDatasetOnboardingRoute";
import { useMetadataWorkflowJob } from "@/hooks/useMetadataWorkflowJob";
import { useModalFocus } from "@/hooks/useModalFocus";
import { isMetadataUpdate } from "@/lib/datasetMetadata/gateway";
import DatasetSidebarSection from "./DatasetSidebarSection";

const workflowLabels = {
  submitted: { label: "Update submitted", color: "info" },
  "in-progress": { label: "Update in progress", color: "info" },
  failed: { label: "Update failed", color: "error" },
  succeeded: { label: "Update complete", color: "success" },
  unavailable: { label: "Progress unavailable", color: "grey" },
} as const;

function workflowStatusOf(
  workflow: DatasetOnboardingRouteController,
  datasetId: string,
): keyof typeof workflowLabels {
  if (
    (workflow.snapshot && !isMetadataUpdate(workflow.snapshot, datasetId)) ||
    workflow.stopReason === "access-denied" ||
    workflow.stopReason === "reference-unavailable"
  ) {
    return "unavailable";
  }
  const { processing } = workflow.view;
  if (processing === "succeeded" || processing === "failed") return processing;
  if (processing === "running" || processing === "pending")
    return "in-progress";
  return "submitted";
}

export default function DatasetMetadataSection({
  datasetId,
  onRefresh,
}: {
  datasetId: string;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editingAfterFailure, setEditingAfterFailure] = useState(false);
  const [saving, setSaving] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const { datasetMetadata, datasetPermissions } = useApi();
  const { job, setJob, checking, recheck } = useMetadataWorkflowJob(
    datasetPermissions.scope,
    datasetId,
    datasetMetadata,
    { observeShared: !open },
  );
  const workflow = useDatasetOnboardingRoute({
    processInstanceIdParam: job?.id,
    storage: null,
  });
  const workflowStatus = workflowStatusOf(workflow, datasetId);
  const showProgress = job !== null && !editingAfterFailure;
  const status = workflowLabels[workflowStatus];
  const ActionIcon = job ? Eye : Pencil;
  const modalTitleId = useId();
  const modalRef = useRef<HTMLDivElement>(null);
  const refreshedJobId = useRef<string>(null);
  useModalFocus({
    active: open,
    containerRef: modalRef,
    onEscape: requestClose,
  });

  const completedJobId =
    (workflowStatus === "succeeded" || workflowStatus === "failed") &&
    workflow.snapshot &&
    isMetadataUpdate(workflow.snapshot, datasetId)
      ? job?.id
      : undefined;

  useEffect(() => {
    if (!completedJobId || refreshedJobId.current === completedJobId) return;
    refreshedJobId.current = completedJobId;
    if (!open && workflowStatus === "succeeded") setJob(null);
    onRefresh();
  }, [completedJobId, onRefresh, open, workflowStatus, setJob]);

  function close() {
    setConfirmDiscard(false);
    setEditingAfterFailure(false);
    setDirty(false);
    setOpen(false);
    if (needsRefresh) {
      setNeedsRefresh(false);
      recheck();
      onRefresh();
    }
    if (workflowStatus === "succeeded") setJob(null);
  }

  function requestClose() {
    if (saving) return;
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    close();
  }

  return (
    <DatasetSidebarSection
      title="Metadata"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={checking}
          aria-label={
            checking
              ? "Checking for metadata updates"
              : job
                ? undefined
                : "Edit metadata"
          }
          onClick={() => setOpen(true)}
          className="shrink-0 gap-1.5 max-lg:h-11"
        >
          <ActionIcon aria-hidden="true" className="size-4" />
          {job ? "View progress" : "Edit"}
        </Button>
      }
    >
      {job && (
        <div role="status" aria-label="Metadata update">
          <Chip color={status.color} size="xs">
            {status.label}
          </Chip>
        </div>
      )}
      {open &&
        createPortal(
          <>
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/60 p-3 sm:p-4">
              <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                className="absolute inset-0"
                disabled={saving || confirmDiscard}
                onClick={requestClose}
              />
              <div
                ref={modalRef}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-hidden={confirmDiscard || undefined}
                aria-labelledby={modalTitleId}
                inert={confirmDiscard}
                className="relative flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-lg bg-white shadow-2xl focus:outline-none"
              >
                <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-6">
                  <h2
                    id={modalTitleId}
                    className="text-H6-18-semibold text-slate-850"
                  >
                    {showProgress
                      ? "Metadata update progress"
                      : "Edit metadata"}
                  </h2>
                  <button
                    type="button"
                    aria-label="Close"
                    disabled={saving}
                    onClick={requestClose}
                    className="rounded-sm p-2 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <X className="size-5 text-icon" />
                  </button>
                </div>
                <div className="flex min-h-0 flex-col overflow-hidden p-4 sm:p-6">
                  {showProgress ? (
                    <MetadataWorkflowProgress
                      key={job.id}
                      job={job}
                      datasetId={datasetId}
                      workflow={workflow}
                      onVerified={onRefresh}
                      onEditAfterFailure={() => setEditingAfterFailure(true)}
                      onDone={() => {
                        close();
                        setJob(null);
                        if (workflowStatus !== "succeeded") recheck();
                      }}
                    />
                  ) : (
                    <EditDatasetForm
                      datasetId={datasetId}
                      failedSubmission={
                        editingAfterFailure ? job?.submission : undefined
                      }
                      retryFromCurrent={editingAfterFailure && !job?.submission}
                      dialog={{
                        onClose: requestClose,
                        onRefreshNeeded: () => setNeedsRefresh(true),
                        onDirtyChange: setDirty,
                        onSavingChange: setSaving,
                        onStarted: (newJob) => {
                          setDirty(false);
                          setEditingAfterFailure(false);
                          setJob(newJob);
                        },
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
            <ConfirmationModal
              isVisible={confirmDiscard}
              onClose={() => setConfirmDiscard(false)}
              onConfirm={close}
              title="Discard unsaved changes?"
              message1="Any remaining edits in this form will be discarded."
              message2=""
              cancelText="Keep editing"
              confirmText="Discard changes"
              confirmVariant="danger"
              actionLayout="responsive"
              focusScope="layered"
              initialFocus="cancel"
            />
          </>,
          document.body,
        )}
    </DatasetSidebarSection>
  );
}
