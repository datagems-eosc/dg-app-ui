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
  | { kind: "unauthenticated"; retryAfterRefresh: ReadWithAccess }
  | {
      kind: "ready";
      dataset: DatasetMetadata;
      vocabulary: FieldOfScienceCategory[];
    };

type EditAccess = "allowed" | "denied" | "unauthenticated" | "unavailable";

type ReadWithAccess = (
  signal: AbortSignal,
) => Promise<{ dataset: DatasetMetadata; access: EditAccess } | null>;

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
  const [editingAfterFailure, setEditingAfterFailure] = useState(false);
  const { job, setJob } = useMetadataWorkflowJob(
    dialog ? null : datasetPermissions.scope,
    datasetId,
  );
  const showProgress =
    state.kind === "ready" && job !== null && !editingAfterFailure;
  const workflow = useDatasetOnboardingRoute({
    processInstanceIdParam: showProgress ? job.id : undefined,
    storage: null,
  });
  const router = useRouter();

  const { readGlobalPermissions } = datasetPermissions.gateway;
  const readWithAccess = useCallback<ReadWithAccess>(
    async (signal) => {
      const [dataset, global] = await Promise.all([
        datasetMetadata.read(datasetId, signal),
        readGlobalPermissions(signal, { retryOn401: false }),
      ]);
      if (!dataset) return null;
      if (canEditDataset(dataset.permissions, global.evidence)) {
        return { dataset, access: "allowed" };
      }
      if (global.failure?.kind === "unauthorized") {
        return { dataset, access: "unauthenticated" };
      }
      return {
        dataset,
        access: global.evidence.kind === "read" ? "denied" : "unavailable",
      };
    },
    [datasetId, datasetMetadata, readGlobalPermissions],
  );

  const retryAfterRefresh =
    state.kind === "unauthenticated" ? state.retryAfterRefresh : undefined;
  useEffect(() => {
    if (showProgress) return;
    const refreshed = retryAfterRefresh && retryAfterRefresh !== readWithAccess;
    if (state.kind !== "loading" && !refreshed) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const result = await readWithAccess(signal);
        if (signal.aborted) return;
        if (!result || result.access === "unavailable") {
          setState({ kind: "unavailable" });
        } else if (result.access === "unauthenticated") {
          setState({
            kind: "unauthenticated",
            retryAfterRefresh: readWithAccess,
          });
        } else if (result.access === "denied") {
          setState({ kind: "denied" });
        } else {
          const loadVocabulary = () =>
            getFieldsOfScience({ signal, retryOn401: false })
              .then(processFieldsOfScience)
              .catch(() => []);
          let vocabulary = cachedFieldsOfScience() ?? (await loadVocabulary());
          if (!signal.aborted && vocabulary.length === 0) {
            vocabulary = await loadVocabulary();
          }
          if (!signal.aborted) {
            setState({ kind: "ready", dataset: result.dataset, vocabulary });
          }
        }
      } catch (error) {
        if (signal.aborted) return;
        const status =
          error instanceof GatewayError ? error.details.status : null;
        if (status === 401) {
          setState({
            kind: "unauthenticated",
            retryAfterRefresh: readWithAccess,
          });
        } else if (status === 403) {
          setState({ kind: "denied" });
        } else {
          setState({ kind: "unavailable" });
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [
    getFieldsOfScience,
    showProgress,
    readWithAccess,
    retryAfterRefresh,
    state.kind,
  ]);

  if (showProgress) {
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
          onEditAfterFailure={() => {
            setState({ kind: "loading" });
            setEditingAfterFailure(true);
          }}
          onDone={() => {
            setJob(null);
            back();
          }}
        />
        <Button type="button" variant="outline" onClick={back}>
          Back to dataset
        </Button>
      </section>
    );
  }
  if (state.kind === "ready") {
    return (
      <EditableMetadataForm
        dataset={state.dataset}
        vocabulary={state.vocabulary}
        startUpdate={datasetMetadata.startUpdate}
        failedSubmission={
          failedSubmission ??
          (editingAfterFailure ? job?.submission : undefined)
        }
        retryFromCurrent={
          retryFromCurrent || (editingAfterFailure && !job?.submission)
        }
        onStarted={
          dialog?.onStarted ??
          ((newJob) => {
            setEditingAfterFailure(false);
            setJob(newJob);
          })
        }
        readWithAccess={readWithAccess}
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
  | "unconfirmed";

function EditableMetadataForm({
  dataset,
  vocabulary,
  startUpdate,
  failedSubmission,
  retryFromCurrent,
  onStarted,
  readWithAccess,
  dialog,
}: {
  dataset: DatasetMetadata;
  vocabulary: FieldOfScienceCategory[];
  startUpdate: ReturnType<typeof useApi>["datasetMetadata"]["startUpdate"];
  failedSubmission?: MetadataWorkflowSubmission;
  retryFromCurrent?: boolean;
  onStarted: (job: MetadataWorkflowJob) => void;
  readWithAccess: ReadWithAccess;
  dialog?: EditDatasetDialogActions;
}) {
  const router = useRouter();
  const [{ source, draft }, setEditor] = useState(() => {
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
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [restriction, setRestriction] = useState<{
    retryAfterRefresh?: ReadWithAccess;
  } | null>(null);
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pending.current?.abort(), []);

  const retryAfterRefresh = restriction?.retryAfterRefresh;
  useEffect(() => {
    if (!retryAfterRefresh || retryAfterRefresh === readWithAccess) return;
    const controller = new AbortController();
    const { signal } = controller;
    function allowManualRetry() {
      setRestriction(null);
      setSaveState((previous) =>
        previous === "idle" ? "access-unavailable" : previous,
      );
    }
    void readWithAccess(signal)
      .then((result) => {
        if (signal.aborted) return;
        if (result?.access === "allowed") {
          setRestriction(null);
        } else if (result?.access === "denied") {
          setRestriction({});
        } else if (!result || result.access === "unavailable") {
          allowManualRetry();
        }
      })
      .catch((error: unknown) => {
        if (signal.aborted) return;
        const status =
          error instanceof GatewayError ? error.details.status : null;
        if (status === 403) {
          setRestriction({});
        } else if (status !== 401) {
          allowManualRetry();
        }
      });
    return () => controller.abort();
  }, [readWithAccess, retryAfterRefresh]);

  const saving = saveState === "saving";
  const denied = restriction !== null;
  const disabled =
    saving ||
    denied ||
    saveState === "unconfirmed" ||
    saveState === "process-active";
  const isDirty =
    JSON.stringify(draft) !== JSON.stringify(editDraft(source, vocabulary));
  const failedUpdate = failedSubmission?.update;
  const retryUpdate =
    !isDirty && failedUpdate && matchesMetadataUpdate(source, failedUpdate)
      ? failedUpdate
      : undefined;
  const retry = !isDirty && (retryUpdate !== undefined || retryFromCurrent);
  const canSubmit = !disabled && (isDirty || retry);
  const onDirtyChange = dialog?.onDirtyChange;
  useLayoutEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  function restrictAccess(access: "denied" | "unauthenticated") {
    if (access === "denied") dialog?.onRefreshNeeded();
    setRestriction(
      access === "unauthenticated" ? { retryAfterRefresh: readWithAccess } : {},
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    setSaveState("saving");
    dialog?.onSavingChange(true);
    let submitting = false;
    try {
      const current = await readWithAccess(signal);
      if (signal.aborted) return;
      if (current?.access === "unavailable") {
        setSaveState("access-unavailable");
        return;
      }
      if (current && current.access !== "allowed") {
        restrictAccess(current.access);
        setSaveState("idle");
        return;
      }
      if (!current) {
        setSaveState("unavailable");
        return;
      }
      if (retryUpdate && !matchesMetadataUpdate(current.dataset, retryUpdate)) {
        setSaveState("conflict");
        return;
      }
      const result = prepareMetadataUpdate(
        source,
        draft,
        vocabulary,
        current.dataset,
      );
      setErrors(result.errors);
      if (!result.update) {
        setSaveState(result.conflict ? "conflict" : "idle");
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
      submitting = true;
      const update = retryUpdate ?? result.update;
      const id = await startUpdate(update, signal);
      if (!signal.aborted)
        onStarted({
          id,
          submission: { baseline: current.dataset, update },
        });
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof MetadataWorkflowValidationError) {
        setErrors(metadataWorkflowFormErrors(error.fieldErrors));
        setSaveState("rejected");
        return;
      }
      const details = error instanceof GatewayError ? error.details : null;
      const status = details?.status;
      if (status === 401 || status === 403) {
        const denied =
          status === 403 ||
          (submitting && details?.code === GATEWAY_FORBIDDEN_CODE);
        restrictAccess(denied ? "denied" : "unauthenticated");
        setSaveState("idle");
      } else if (!submitting) {
        setSaveState("unavailable");
      } else if (status === 409) {
        setSaveState("process-active");
      } else if (status === 404) {
        setSaveState("dataset-unavailable");
      } else if (status === 400) {
        setSaveState("rejected");
      } else {
        dialog?.onRefreshNeeded();
        setSaveState("unconfirmed");
      }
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
              data={draft.basicInfo}
              onChange={(basicInfo) => setDraft({ ...draft, basicInfo })}
              errors={errors.basicInfo}
            />
          </FormSectionLayout>
          <FormSectionLayout title="Classification">
            <Classification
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
        {saving && (
          <Notice tone="neutral" title="Saving dataset metadata" active />
        )}
        {saveState === "unchanged" && !isDirty && (
          <Notice
            tone="neutral"
            title="The metadata already has these values"
          />
        )}
        {denied && (
          <Notice
            tone="problem"
            title="You can't save changes to this dataset"
            body={retryAfterRefresh ? SESSION_REFRESH_MESSAGE : undefined}
          />
        )}
        {saveState === "rejected" && (
          <Notice
            tone="problem"
            title="The changes couldn't be saved"
            body="Review the metadata and try again."
          />
        )}
        {saveState === "unavailable" && (
          <Notice
            tone="problem"
            title="We couldn't verify the current metadata"
            body="Your changes are still in the form."
          />
        )}
        {saveState === "access-unavailable" && (
          <Notice
            tone="problem"
            title="We couldn't check your edit access"
            body="Your draft is still here. Try saving again to check access."
          />
        )}
        {saveState === "conflict" && (
          <Notice
            tone="caution"
            title="The dataset changed while you were editing"
            body="Open the dataset in another tab to compare the latest values. Your draft is still here."
          />
        )}
        {saveState === "unconfirmed" && (
          <Notice
            tone="problem"
            title="We couldn't confirm that the update started"
            body="The update may have started. Your draft is still here."
          />
        )}
        {saveState === "process-active" && (
          <Notice
            tone="caution"
            title="This dataset can't be updated right now"
            body="Another process may be running, or the dataset may still be processing. Your draft is still here."
          />
        )}
        {saveState === "dataset-unavailable" && (
          <Notice
            tone="caution"
            title="The metadata update is unavailable"
            body="Your draft is still here."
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
          {saving ? "Saving changes…" : retry ? "Retry update" : "Save changes"}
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
