"use client";

import { Button } from "@ui/Button";
import { AdditionalInformation } from "@ui/datasets/AdditionalInformation";
import { BasicInformation } from "@ui/datasets/BasicInformation";
import { Classification } from "@ui/datasets/Classification";
import { FormSectionLayout } from "@ui/FormSectionLayout";
import { Notice } from "@ui/Notice";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { MetadataWorkflowProgress } from "@/components/DatasetMetadata/MetadataWorkflowProgress";
import { APP_ROUTES } from "@/config/appUrls";
import { useApi } from "@/hooks/useApi";
import { useDatasetOnboardingRoute } from "@/hooks/useDatasetOnboardingRoute";
import {
  type MetadataWorkflowJob,
  type MetadataWorkflowSubmission,
  useMetadataWorkflowJob,
} from "@/hooks/useMetadataWorkflowJob";
import {
  canRecoverFields,
  editDraft,
  emptyFormErrors,
  matchesMetadataUpdate,
  metadataWorkflowFormErrors,
  prepareMetadataUpdate,
} from "@/lib/datasetMetadata/form";
import {
  type DatasetMetadata,
  isDatasetId,
  MetadataWorkflowValidationError,
} from "@/lib/datasetMetadata/gateway";
import { canEditDataset } from "@/lib/datasetPermissions/model";
import type { FieldOfScienceCategory } from "@/lib/fieldsOfScience";
import { GatewayError } from "@/lib/gatewayError";
import { cn, getNavigationUrl } from "@/lib/utils";
import {
  cachedFieldsOfScience,
  processFieldsOfScience,
} from "@/lib/vocabularyService";

type ReadState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "denied" }
  | { kind: "unauthenticated"; credentialVersion: number }
  | {
      kind: "ready";
      dataset: DatasetMetadata;
      vocabulary: FieldOfScienceCategory[];
    };

type EditAccess =
  | { access: "allowed"; dataset: DatasetMetadata }
  | { access: "denied" | "unauthenticated" | "unavailable" | "missing" };

type ReadWithAccess = (signal: AbortSignal) => Promise<EditAccess>;

function useRecheckAfterRefresh({
  initial = false,
  credentialVersion,
  blockedVersion,
  check,
}: {
  initial?: boolean;
  credentialVersion: number;
  blockedVersion: number | null;
  check: (signal: AbortSignal, version: number) => Promise<void>;
}) {
  const latestCheck = useRef(check);
  useLayoutEffect(() => {
    latestCheck.current = check;
  }, [check]);
  useEffect(() => {
    if (
      !initial &&
      (blockedVersion === null || blockedVersion === credentialVersion)
    )
      return;
    const controller = new AbortController();
    void latestCheck.current(controller.signal, credentialVersion);
    return () => controller.abort();
  }, [initial, credentialVersion, blockedVersion]);
}

const SESSION_REFRESH_MESSAGE =
  "This page will check your edit access once your session refreshes.";
const GATEWAY_FORBIDDEN_CODE = 101;

export interface EditDatasetDialogActions {
  onClose: () => void;
  onRefreshNeeded: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onSavingChange: (saving: boolean) => void;
  onStarted: (job: MetadataWorkflowJob) => void;
}

interface EditDatasetFormProps {
  datasetId: string;
  dialog?: EditDatasetDialogActions;
  failedSubmission?: MetadataWorkflowSubmission;
  retryFromCurrent?: boolean;
}

export default function EditDatasetForm({
  datasetId,
  dialog,
  failedSubmission,
  retryFromCurrent,
}: EditDatasetFormProps) {
  const { datasetPermissions } = useApi();
  const { scope, auth } = datasetPermissions;

  if (!isDatasetId(datasetId)) {
    return <Notice tone="problem" title="Dataset not found" />;
  }
  if (auth === "loading") {
    return <Notice tone="neutral" title="Loading dataset metadata" active />;
  }
  if (!scope) {
    return <Notice tone="caution" title="Sign in to edit dataset metadata" />;
  }

  return (
    <ScopedEditDataset
      key={JSON.stringify([scope.principalId, scope.gatewayOrigin, datasetId])}
      datasetId={datasetId}
      dialog={dialog}
      failedSubmission={failedSubmission}
      retryFromCurrent={retryFromCurrent}
    />
  );
}

function ScopedEditDataset({
  datasetId,
  dialog,
  failedSubmission,
  retryFromCurrent,
}: EditDatasetFormProps) {
  const { datasetMetadata, datasetPermissions, getFieldsOfScience } = useApi();
  const [state, setState] = useState<ReadState>({ kind: "loading" });
  const [interrupted, setInterrupted] = useState<InterruptedEdit>();
  const [editingAfterFailure, setEditingAfterFailure] = useState(false);
  const { job, setJob, checking, recheck } = useMetadataWorkflowJob(
    dialog ? null : datasetPermissions.scope,
    datasetId,
    datasetMetadata,
    { discover: state.kind === "ready" },
  );
  const showProgress =
    state.kind === "ready" && job !== null && !editingAfterFailure;
  const workflow = useDatasetOnboardingRoute({
    processInstanceIdParam: showProgress ? job.id : undefined,
    storage: null,
  });
  const router = useRouter();

  const {
    credentialVersion,
    gateway: { readGlobalPermissions },
  } = datasetPermissions;
  const readWithAccess = useCallback<ReadWithAccess>(
    async (signal) => {
      try {
        const [dataset, global] = await Promise.all([
          datasetMetadata.read(datasetId, signal),
          readGlobalPermissions(signal, { retryOn401: false }),
        ]);
        if (!dataset) return { access: "missing" };
        if (canEditDataset(dataset.permissions, global.evidence)) {
          return { dataset, access: "allowed" };
        }
        if (global.failure?.kind === "unauthorized")
          return { access: "unauthenticated" };
        return {
          access: global.evidence.kind === "read" ? "denied" : "unavailable",
        };
      } catch (error) {
        const status =
          error instanceof GatewayError ? error.details.status : null;
        switch (status) {
          case 401:
            return { access: "unauthenticated" };
          case 403:
            return { access: "denied" };
          case 404:
            return { access: "missing" };
          default:
            return { access: "unavailable" };
        }
      }
    },
    [datasetId, datasetMetadata, readGlobalPermissions],
  );

  useRecheckAfterRefresh({
    initial: state.kind === "loading",
    credentialVersion,
    blockedVersion:
      state.kind === "unauthenticated" ? state.credentialVersion : null,
    check: async (signal, version) => {
      const result = await readWithAccess(signal);
      if (signal.aborted) return;
      switch (result.access) {
        case "denied":
          setState({ kind: "denied" });
          return;
        case "unauthenticated":
          setState({ kind: "unauthenticated", credentialVersion: version });
          return;
        case "unavailable":
        case "missing":
          setState({ kind: "unavailable" });
          return;
        case "allowed": {
          const loadVocabulary = () =>
            getFieldsOfScience({ signal, retryOn401: false })
              .then(processFieldsOfScience)
              .catch(() => []);
          let vocabulary = cachedFieldsOfScience() ?? (await loadVocabulary());
          if (!signal.aborted && vocabulary.length === 0) {
            vocabulary = await loadVocabulary();
          }
          if (!signal.aborted)
            setState({ kind: "ready", dataset: result.dataset, vocabulary });
        }
      }
    },
  });

  if (checking)
    return (
      <Notice tone="neutral" title="Checking for metadata updates" active />
    );
  if (showProgress) {
    const resume = () => {
      setJob(null);
      setInterrupted((current) => current && { ...current, locked: false });
    };
    const back = () =>
      router.push(getNavigationUrl(APP_ROUTES.DATASET_DETAILS(datasetId)));
    return (
      <section className="space-y-4">
        <h2 className="text-H6-18-semibold">Metadata update progress</h2>
        <MetadataWorkflowProgress
          key={job.id}
          job={job}
          datasetId={datasetId}
          workflow={workflow}
          onEditAfterFailure={
            interrupted
              ? resume
              : () => {
                  setState({ kind: "loading" });
                  setEditingAfterFailure(true);
                }
          }
          onDone={
            interrupted
              ? resume
              : () => {
                  setJob(null);
                  back();
                }
          }
        />
        <Button type="button" variant="outline" onClick={back}>
          Back to dataset
        </Button>
      </section>
    );
  }
  if (state.kind === "ready") {
    const failed =
      failedSubmission ?? (editingAfterFailure ? job?.submission : undefined);
    if (
      failed &&
      !canRecoverFields(
        failed.baseline,
        failed.update,
        state.dataset,
        state.vocabulary,
      )
    ) {
      return (
        <div className="space-y-4">
          <Notice
            tone="caution"
            title="We couldn't restore the selected fields of science"
            body="Your draft is still here. Reload the list to continue editing."
          />
          <Button type="button" onClick={() => setState({ kind: "loading" })}>
            Retry loading fields of science
          </Button>
        </div>
      );
    }
    return (
      <EditableMetadataForm
        interrupted={interrupted}
        onConflict={(editor, retry) => {
          setInterrupted({ editor, locked: true, retry });
          setEditingAfterFailure(false);
          setJob(null);
          recheck();
        }}
        dataset={state.dataset}
        vocabulary={state.vocabulary}
        startUpdate={datasetMetadata.startUpdate}
        failedSubmission={failed}
        retryFromCurrent={
          interrupted?.retry ||
          retryFromCurrent ||
          (editingAfterFailure && !job?.submission)
        }
        onStarted={
          dialog?.onStarted ??
          ((newJob) => {
            setEditingAfterFailure(false);
            setInterrupted(undefined);
            setJob(newJob);
          })
        }
        readWithAccess={readWithAccess}
        credentialVersion={credentialVersion}
        dialog={dialog}
      />
    );
  }
  return (
    <div aria-live="polite">
      {state.kind === "loading" ? (
        <Notice tone="neutral" title="Loading dataset metadata" active />
      ) : state.kind === "denied" ? (
        <Notice tone="caution" title="You can't edit this dataset" />
      ) : state.kind === "unauthenticated" ? (
        <Notice
          tone="caution"
          title="Waiting for your session to refresh"
          body={SESSION_REFRESH_MESSAGE}
        />
      ) : (
        <Notice tone="problem" title="We couldn't load this dataset" />
      )}
    </div>
  );
}

type SaveState =
  | "idle"
  | "saving"
  | "unchanged"
  | "conflict"
  | "unavailable"
  | "access-unavailable"
  | "process-active"
  | "dataset-unavailable"
  | "rejected"
  | "unconfirmed"
  | "denied"
  | "unauthenticated";

const DRAFT_RETAINED = "Your draft is still here.";
type SaveNotice = Pick<
  React.ComponentProps<typeof Notice>,
  "tone" | "title" | "body" | "active"
> & { locks: boolean };

const SAVE_NOTICES = {
  idle: null,
  saving: {
    tone: "neutral",
    title: "Saving dataset metadata",
    active: true,
    locks: true,
  },
  unchanged: {
    tone: "neutral",
    title: "The metadata already has these values",
    locks: false,
  },
  conflict: {
    tone: "caution",
    title: "The dataset changed while you were editing",
    body: `Open the dataset in another tab to compare the latest values. ${DRAFT_RETAINED}`,
    locks: false,
  },
  unavailable: {
    tone: "problem",
    title: "We couldn't verify the current metadata",
    body: "Your changes are still in the form.",
    locks: false,
  },
  "access-unavailable": {
    tone: "problem",
    title: "We couldn't check your edit access",
    body: `${DRAFT_RETAINED} Try saving again to check access.`,
    locks: false,
  },
  "process-active": {
    tone: "caution",
    title: "This dataset can't be updated right now",
    body: `Another process may be running, or the dataset may still be processing. ${DRAFT_RETAINED}`,
    locks: true,
  },
  "dataset-unavailable": {
    tone: "caution",
    title: "The metadata update is unavailable",
    body: DRAFT_RETAINED,
    locks: false,
  },
  rejected: {
    tone: "problem",
    title: "The changes couldn't be saved",
    body: "Check the highlighted fields and try again.",
    locks: false,
  },
  unconfirmed: {
    tone: "problem",
    title: "We couldn't confirm that the update started",
    body: `The update may have started. ${DRAFT_RETAINED}`,
    locks: true,
  },
  denied: {
    tone: "problem",
    title: "You can't save changes to this dataset",
    locks: true,
  },
  unauthenticated: {
    tone: "problem",
    title: "You can't save changes to this dataset",
    body: SESSION_REFRESH_MESSAGE,
    locks: true,
  },
} satisfies Record<SaveState, SaveNotice | null>;

type EditorState = {
  source: DatasetMetadata;
  draft: ReturnType<typeof editDraft>;
};
type InterruptedEdit = { editor: EditorState; locked: boolean; retry: boolean };

function EditableMetadataForm({
  interrupted,
  onConflict,
  dataset,
  vocabulary,
  startUpdate,
  failedSubmission,
  retryFromCurrent,
  onStarted,
  readWithAccess,
  credentialVersion,
  dialog,
}: {
  interrupted?: InterruptedEdit;
  onConflict: (editor: EditorState, retry: boolean) => void;
  dataset: DatasetMetadata;
  vocabulary: FieldOfScienceCategory[];
  startUpdate: ReturnType<typeof useApi>["datasetMetadata"]["startUpdate"];
  failedSubmission?: MetadataWorkflowSubmission;
  retryFromCurrent?: boolean;
  onStarted: (job: MetadataWorkflowJob) => void;
  readWithAccess: ReadWithAccess;
  credentialVersion: number;
  dialog?: EditDatasetDialogActions;
}) {
  const router = useRouter();
  const [{ source, draft }, setEditor] = useState(() => {
    if (interrupted) return interrupted.editor;
    if (!failedSubmission) {
      return { source: dataset, draft: editDraft(dataset, vocabulary) };
    }
    const { baseline, update } = failedSubmission;
    const previousDraft = editDraft({ ...baseline, ...update }, vocabulary);
    const recovered = prepareMetadataUpdate(
      baseline,
      previousDraft,
      vocabulary,
      dataset,
    );
    if (!recovered.update) return { source: baseline, draft: previousDraft };
    return {
      source: dataset,
      draft: editDraft({ ...dataset, ...recovered.update }, vocabulary),
    };
  });
  const setDraft = (next: typeof draft) => setEditor({ source, draft: next });
  const [errors, setErrors] = useState(emptyFormErrors);
  const [saveState, setSaveState] = useState<SaveState>(
    interrupted?.locked ? "process-active" : "idle",
  );
  const blockedVersion = useRef<number>(credentialVersion);
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pending.current?.abort(), []);

  useRecheckAfterRefresh({
    credentialVersion,
    blockedVersion:
      saveState === "unauthenticated" ? blockedVersion.current : null,
    check: async (signal, version) => {
      const result = await readWithAccess(signal);
      if (signal.aborted) return;
      switch (result.access) {
        case "allowed":
          setSaveState("idle");
          return;
        case "denied":
          setSaveState("denied");
          return;
        case "missing":
        case "unavailable":
          setSaveState("access-unavailable");
          return;
        case "unauthenticated":
          blockedVersion.current = version;
      }
    },
  });

  const saving = saveState === "saving";
  const denied = saveState === "denied" || saveState === "unauthenticated";
  const [pendingKeyword, setPendingKeyword] = useState(false);
  const [pendingLanguage, setPendingLanguage] = useState(false);
  const isDirty =
    JSON.stringify(draft) !== JSON.stringify(editDraft(source, vocabulary));
  const notice: SaveNotice | null =
    saveState === "unchanged" && isDirty ? null : SAVE_NOTICES[saveState];
  const failedUpdate = failedSubmission?.update;
  const retry =
    !isDirty && (failedSubmission !== undefined || retryFromCurrent);
  const resubmitStored =
    retry && (!failedUpdate || !matchesMetadataUpdate(source, failedUpdate));
  const canSubmit = !notice?.locks && (isDirty || retry);
  const onDirtyChange = dialog?.onDirtyChange;
  useLayoutEffect(() => {
    onDirtyChange?.(isDirty || pendingKeyword || pendingLanguage);
  }, [isDirty, pendingKeyword, pendingLanguage, onDirtyChange]);

  function restrictAccess(access: "denied" | "unauthenticated") {
    if (access === "denied") dialog?.onRefreshNeeded();
    else blockedVersion.current = credentialVersion;
    setSaveState(access);
  }

  function showWriteError(error: unknown) {
    if (error instanceof MetadataWorkflowValidationError) {
      setErrors(metadataWorkflowFormErrors(error.fields));
      setSaveState("rejected");
      return;
    }
    const details = error instanceof GatewayError ? error.details : null;
    switch (details?.status) {
      case 401:
        restrictAccess(
          details.code === GATEWAY_FORBIDDEN_CODE
            ? "denied"
            : "unauthenticated",
        );
        break;
      case 403:
        restrictAccess("denied");
        break;
      case 409:
        if (dialog) dialog.onRefreshNeeded();
        else onConflict({ source, draft }, Boolean(retry));
        setSaveState("process-active");
        break;
      case 404:
        setSaveState("dataset-unavailable");
        break;
      case 400:
        setSaveState("rejected");
        break;
      default:
        dialog?.onRefreshNeeded();
        setSaveState("unconfirmed");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    setSaveState("saving");
    dialog?.onSavingChange(true);
    try {
      const current = await readWithAccess(signal);
      if (signal.aborted) return;
      switch (current.access) {
        case "denied":
        case "unauthenticated":
          restrictAccess(current.access);
          return;
        case "unavailable":
          setSaveState("access-unavailable");
          return;
        case "missing":
          setSaveState("unavailable");
          return;
        case "allowed":
          break;
      }
      const result = prepareMetadataUpdate(
        source,
        draft,
        vocabulary,
        current.dataset,
      );
      setErrors(result.errors);
      if (!result.update) {
        setSaveState(result.conflict ? "conflict" : "rejected");
        return;
      }
      if (retry && !matchesMetadataUpdate(source, result.update)) {
        setSaveState("conflict");
        return;
      }
      if (!retry && matchesMetadataUpdate(current.dataset, result.update)) {
        setEditor({
          source: current.dataset,
          draft: editDraft(current.dataset, vocabulary),
        });
        setSaveState("unchanged");
        return;
      }
      const update = result.update;
      const id = await startUpdate(update, signal).catch((error: unknown) => {
        if (!signal.aborted) showWriteError(error);
        return null;
      });
      if (id && !signal.aborted)
        onStarted({ id, submission: { baseline: current.dataset, update } });
    } finally {
      pending.current = null;
      dialog?.onSavingChange(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className={dialog ? "flex min-h-0 flex-col" : undefined}
    >
      <div
        className={
          dialog ? "min-h-0 overflow-y-auto overscroll-contain p-px" : undefined
        }
      >
        <fieldset
          disabled={saving || denied}
          className="min-w-0 space-y-6 sm:space-y-8"
        >
          <FormSectionLayout title="Basic information">
            <BasicInformation
              onPendingKeywordChange={setPendingKeyword}
              data={draft.basicInfo}
              onChange={(basicInfo) => setDraft({ ...draft, basicInfo })}
              errors={errors.basicInfo}
            />
          </FormSectionLayout>
          <FormSectionLayout title="Classification">
            <Classification
              onPendingLanguageChange={setPendingLanguage}
              data={draft.classification}
              fieldsOfScienceOptions={vocabulary}
              existingLicense={source.license}
              onChange={(classification) =>
                setDraft({ ...draft, classification })
              }
              errors={errors.classification}
              showCollection={false}
              singleCountry
              requireCountry
            />
          </FormSectionLayout>
          <FormSectionLayout title="Additional information">
            <AdditionalInformation
              data={draft.additionalInfo}
              onChange={(additionalInfo) =>
                setDraft({ ...draft, additionalInfo })
              }
              errors={errors.additionalInfo}
            />
          </FormSectionLayout>
        </fieldset>
      </div>

      <div className={cn("mt-6", dialog && "shrink-0")} aria-live="polite">
        {resubmitStored && !notice && (
          <Notice
            tone="neutral"
            title="Review the saved metadata"
            body="These are the values currently saved for this dataset. Changes from the failed update may be missing. Check the fields before submitting again."
          />
        )}
        {notice && (
          <Notice
            tone={notice.tone}
            title={notice.title}
            body={notice.body}
            active={notice.active}
          />
        )}
      </div>
      <div
        className={cn(
          "mt-6 flex shrink-0 justify-end gap-3",
          dialog ? "flex-wrap" : "flex-col sm:flex-row",
        )}
      >
        <Button type="submit" disabled={!canSubmit}>
          {saving
            ? "Saving changes…"
            : resubmitStored
              ? "Resubmit saved values"
              : retry
                ? "Retry update"
                : "Save changes"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          onClick={
            dialog?.onClose ??
            (() =>
              router.push(
                getNavigationUrl(APP_ROUTES.DATASET_DETAILS(source.id)),
              ))
          }
        >
          {dialog ? "Cancel" : "Back to dataset"}
        </Button>
      </div>
    </form>
  );
}
