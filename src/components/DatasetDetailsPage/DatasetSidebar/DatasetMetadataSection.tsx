"use client";

import { Button } from "@ui/Button";
import { Chip } from "@ui/Chip";
import { Modal, ModalBody, ModalHeader } from "flowbite-react";
import { Eye, Pencil } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import EditDatasetForm from "@/components/AddDatasetForm/EditDatasetForm";
import { MetadataWorkflowProgress } from "@/components/DatasetMetadata/MetadataWorkflowProgress";
import { useApi } from "@/hooks/useApi";
import {
  type DatasetOnboardingRouteController,
  useDatasetOnboardingRoute,
} from "@/hooks/useDatasetOnboardingRoute";
import { useMetadataWorkflowJob } from "@/hooks/useMetadataWorkflowJob";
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
  const reportedDataset = workflow.snapshot?.datasetId?.toLowerCase();
  if (
    (reportedDataset && reportedDataset !== datasetId.toLowerCase()) ||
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
  const { job, setJob } = useMetadataWorkflowJob(
    useApi().datasetPermissions.scope,
    datasetId,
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
  const confirmationActions = useRef<HTMLDivElement>(null);
  const editorFocus = useRef<HTMLElement | null>(null);
  const refreshedJobId = useRef<string>(null);

  const completedJobId =
    (workflowStatus === "succeeded" || workflowStatus === "failed") &&
    workflow.snapshot?.datasetId?.toLowerCase() === datasetId.toLowerCase()
      ? job?.id
      : undefined;

  useEffect(() => {
    if (!completedJobId || refreshedJobId.current === completedJobId) return;
    refreshedJobId.current = completedJobId;
    onRefresh();
  }, [completedJobId, onRefresh]);

  useLayoutEffect(() => {
    if (confirmDiscard) {
      const frame = requestAnimationFrame(() => {
        confirmationActions.current?.querySelector("button")?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }
    editorFocus.current?.focus();
    editorFocus.current = null;
  }, [confirmDiscard]);

  function close() {
    editorFocus.current = null;
    setConfirmDiscard(false);
    setEditingAfterFailure(false);
    setDirty(false);
    setOpen(false);
    if (needsRefresh) {
      setNeedsRefresh(false);
      onRefresh();
    }
    if (workflowStatus === "succeeded") setJob(null);
  }

  function requestClose() {
    if (saving) return;
    if (confirmDiscard) {
      setConfirmDiscard(false);
      return;
    }
    if (dirty) {
      const focused = document.activeElement;
      editorFocus.current = focused instanceof HTMLElement ? focused : null;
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
          aria-label={job ? undefined : "Edit metadata"}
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
      <Modal
        show={open}
        onClose={requestClose}
        dismissible={!saving}
        size="3xl"
        theme={{
          root: {
            base: "fixed inset-0 z-50",
            show: { on: "flex bg-gray-900/60" },
            sizes: { "3xl": "max-w-3xl" },
          },
          content: {
            base: "relative w-full p-3 sm:p-4",
            inner:
              "flex max-h-[90dvh] flex-col overflow-hidden rounded-lg bg-white shadow-2xl",
          },
          header: {
            base: "flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-6",
            title: "text-H6-18-semibold text-slate-850",
          },
        }}
      >
        <ModalHeader as="h2">
          {showProgress
            ? "Metadata update progress"
            : confirmDiscard
              ? "Discard unsaved changes?"
              : "Edit metadata"}
        </ModalHeader>
        <ModalBody className="flex min-h-0 flex-col overflow-hidden p-4 sm:p-6">
          {showProgress ? (
            <MetadataWorkflowProgress
              key={job.id}
              job={job}
              datasetId={datasetId}
              workflow={workflow}
              onEditAfterFailure={() => setEditingAfterFailure(true)}
              onDone={() => {
                close();
                setJob(null);
              }}
            />
          ) : (
            <div
              className={confirmDiscard ? "hidden" : "flex min-h-0 flex-col"}
            >
              <EditDatasetForm
                datasetId={datasetId}
                failedSubmission={
                  editingAfterFailure ? job?.submission : undefined
                }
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
            </div>
          )}
          {confirmDiscard && (
            <>
              <p className="text-sm text-gray-750">
                Any remaining edits in this form will be discarded.
              </p>
              <div
                ref={confirmationActions}
                className="mt-6 flex flex-wrap justify-end gap-3"
              >
                <Button type="button" onClick={requestClose}>
                  Keep editing
                </Button>
                <Button type="button" variant="outline" onClick={close}>
                  Discard changes
                </Button>
              </div>
            </>
          )}
        </ModalBody>
      </Modal>
    </DatasetSidebarSection>
  );
}
