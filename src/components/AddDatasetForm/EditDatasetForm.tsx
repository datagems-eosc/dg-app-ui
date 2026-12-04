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
import { APP_ROUTES } from "@/config/appUrls";
import { useApi } from "@/hooks/useApi";
import {
  editDraft,
  emptyFormErrors,
  matchesMetadataUpdate,
  prepareMetadataUpdate,
} from "@/lib/datasetMetadata/form";
import {
  type DatasetMetadata,
  isDatasetId,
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

interface EditDatasetDialogActions {
  onClose: () => void;
  onRefreshNeeded: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onSavingChange: (saving: boolean) => void;
}

interface EditDatasetFormProps {
  datasetId: string;
  dialog?: EditDatasetDialogActions;
}

export default function EditDatasetForm({
  datasetId,
  dialog,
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
    />
  );
}

function ScopedEditDataset({ datasetId, dialog }: EditDatasetFormProps) {
  const { datasetMetadata, datasetPermissions, getFieldsOfScience } = useApi();
  const [state, setState] = useState<ReadState>({ kind: "loading" });

  const { readGlobalPermissions } = datasetPermissions.gateway;
  const readWithAccess = useCallback<ReadWithAccess>(
    async (signal) => {
      const [dataset, global] = await Promise.all([
        datasetMetadata.read(datasetId, signal),
        readGlobalPermissions(signal, { retryOn401: false }),
      ]);
      if (!dataset) return null;
      if (global.failure?.kind === "unauthorized") {
        return { dataset, access: "unauthenticated" };
      }
      if (canEditDataset(dataset.permissions, global.evidence)) {
        return { dataset, access: "allowed" };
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
          // Give a transient failure one more read before hydrating the form.
          // The dropdown and the save then use exactly the same vocabulary.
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
  }, [getFieldsOfScience, readWithAccess, retryAfterRefresh, state.kind]);

  if (state.kind === "ready") {
    return (
      <EditableMetadataForm
        dataset={state.dataset}
        vocabulary={state.vocabulary}
        save={datasetMetadata.save}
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
  | "saved"
  | "conflict"
  | "unavailable"
  | "access-unavailable"
  | "rejected"
  | "unconfirmed";

function EditableMetadataForm({
  dataset,
  vocabulary,
  save,
  readWithAccess,
  dialog,
}: {
  dataset: DatasetMetadata;
  vocabulary: FieldOfScienceCategory[];
  save: ReturnType<typeof useApi>["datasetMetadata"]["save"];
  readWithAccess: ReadWithAccess;
  dialog?: EditDatasetDialogActions;
}) {
  const router = useRouter();
  const [source, setSource] = useState(dataset);
  const [draft, setDraft] = useState(() => editDraft(dataset, vocabulary));
  const [errors, setErrors] = useState(emptyFormErrors);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [restriction, setRestriction] = useState<{
    retryAfterRefresh?: ReadWithAccess;
  } | null>(null);
  const pending = useRef<AbortController | null>(null);
  // Cancel a preflight read before it can dispatch a write for a replaced editor.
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
    // A refresh permits a new access check. The user still decides to save.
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
  const disabled = saving || denied || !source.datePublished;
  const isDirty =
    JSON.stringify(draft) !== JSON.stringify(editDraft(source, vocabulary));
  const onDirtyChange = dialog?.onDirtyChange;
  useLayoutEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  function restrictAccess(access: "denied" | "unauthenticated") {
    setRestriction(
      access === "unauthenticated" ? { retryAfterRefresh: readWithAccess } : {},
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !isDirty || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    setSaveState("saving");
    dialog?.onSavingChange(true);
    let phase: "preflight" | "save" | "confirmation" = "preflight";
    try {
      const current = await readWithAccess(signal);
      if (signal.aborted) return;
      if (current?.access === "unavailable") {
        // The next explicit save reads access again before it can send a write.
        setSaveState("access-unavailable");
        return;
      }
      if (current && current.access !== "allowed") {
        restrictAccess(current.access);
        setSaveState("idle");
        return;
      }
      if (!current?.dataset.datePublished) {
        setSaveState("unavailable");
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
      dialog?.onRefreshNeeded();
      let confirmed = current.dataset;
      // A previous write can persist even if its confirmation read failed.
      if (!matchesMetadataUpdate(confirmed, result.update)) {
        phase = "save";
        const acknowledged = await save(result.update, signal);
        if (signal.aborted) return;
        phase = "confirmation";
        const updated = acknowledged ? await readWithAccess(signal) : null;
        if (signal.aborted) return;
        if (
          updated?.access === "unauthenticated" ||
          updated?.access === "denied"
        ) {
          restrictAccess(updated.access);
        }
        if (
          !updated ||
          !matchesMetadataUpdate(updated.dataset, result.update)
        ) {
          setSaveState("unconfirmed");
          return;
        }
        confirmed = updated.dataset;
      }
      setSource(confirmed);
      setDraft(editDraft(confirmed, vocabulary));
      setSaveState("saved");
    } catch (error) {
      if (signal.aborted) return;
      const details = error instanceof GatewayError ? error.details : null;
      const status = details?.status;
      if (status === 401 || status === 403) {
        const denied =
          status === 403 ||
          (phase === "save" && details?.code === GATEWAY_FORBIDDEN_CODE);
        restrictAccess(denied ? "denied" : "unauthenticated");
        setSaveState(phase === "confirmation" ? "unconfirmed" : "idle");
      } else if (phase === "preflight") {
        setSaveState("unavailable");
      } else {
        setSaveState(
          phase === "save" && status === 400 ? "rejected" : "unconfirmed",
        );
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
        {!source.datePublished && (
          <Notice
            tone="caution"
            title="This dataset has no publication date"
            body="A publication date is required to save changes."
          />
        )}
        {saveState === "saved" && !isDirty && (
          <Notice tone="success" title="Dataset metadata saved" />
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
            title="We couldn't confirm the save"
            body="Your changes are still in the form."
          />
        )}
      </div>
      <div
        className={cn(
          "mt-6 flex shrink-0 justify-end gap-3",
          dialog ? "flex-wrap" : "flex-col sm:flex-row",
        )}
      >
        <Button type="submit" disabled={disabled || !isDirty}>
          {saving ? "Saving changes…" : "Save changes"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={dialog !== undefined && saving}
          onClick={
            dialog?.onClose ??
            (() =>
              router.push(
                getNavigationUrl(APP_ROUTES.DATASET_DETAILS(source.id)),
              ))
          }
        >
          {dialog
            ? saveState === "saved" && !isDirty
              ? "Done"
              : "Cancel"
            : "Back to dataset"}
        </Button>
      </div>
    </form>
  );
}
