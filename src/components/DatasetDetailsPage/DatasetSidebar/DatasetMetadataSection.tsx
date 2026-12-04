"use client";

import { Button } from "@ui/Button";
import { Modal, ModalBody, ModalHeader } from "flowbite-react";
import { Pencil } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import EditDatasetForm from "@/components/AddDatasetForm/EditDatasetForm";
import {
  MetadataWorkflowProgress,
  type MetadataWorkflowStatus,
} from "@/components/DatasetMetadata/MetadataWorkflowProgress";
import { useApi } from "@/hooks/useApi";
import { useMetadataWorkflowJob } from "@/hooks/useMetadataWorkflowJob";
import DatasetSidebarSection from "./DatasetSidebarSection";

const workflowNotes: Record<MetadataWorkflowStatus, string> = {
  submitted: "Metadata update submitted.",
  "in-progress": "Last reported status: update in progress.",
  failed: "Metadata update incomplete.",
  succeeded: "Metadata update completed.",
  unavailable: "Metadata update submitted. Progress is unavailable.",
};

export default function DatasetMetadataSection({
  datasetId,
  onRefresh,
}: {
  datasetId: string;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const { job, setJob } = useMetadataWorkflowJob(
    useApi().datasetPermissions.scope,
    datasetId,
  );
  const [workflowStatus, setWorkflowStatus] =
    useState<MetadataWorkflowStatus>("submitted");
  const confirmationActions = useRef<HTMLDivElement>(null);
  const editorFocus = useRef<HTMLElement | null>(null);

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
    setDirty(false);
    setOpen(false);
    if (needsRefresh || job) {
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
      empty={job ? workflowNotes[workflowStatus] : undefined}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setOpen(true)}
          className="shrink-0 gap-1.5 max-lg:h-11"
        >
          {!job && <Pencil aria-hidden="true" className="size-4" />}
          {job ? "View update progress" : "Edit metadata"}
        </Button>
      }
    >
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
          {job
            ? "Metadata update progress"
            : confirmDiscard
              ? "Discard unsaved changes?"
              : "Edit metadata"}
        </ModalHeader>
        <ModalBody className="flex min-h-0 flex-col overflow-hidden p-4 sm:p-6">
          {job ? (
            <MetadataWorkflowProgress
              key={job.id}
              job={job}
              datasetId={datasetId}
              onStatusChange={setWorkflowStatus}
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
                dialog={{
                  onClose: requestClose,
                  onRefreshNeeded: () => setNeedsRefresh(true),
                  onDirtyChange: setDirty,
                  onSavingChange: setSaving,
                  onStarted: (newJob) => {
                    setDirty(false);
                    setWorkflowStatus("submitted");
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
