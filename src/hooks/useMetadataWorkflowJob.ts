"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import type {
  createDatasetMetadataGateway,
  DatasetMetadata,
  DatasetMetadataUpdate,
} from "@/lib/datasetMetadata/gateway";
import { METADATA_WORKFLOW_STORAGE_PREFIX } from "@/lib/datasetMetadata/storage";
import { decodeStartResponse } from "@/lib/datasetOnboarding/decode";
import type { OnboardingSessionScope } from "@/lib/datasetOnboarding/recovery";
import type { ProcessInstanceId } from "@/lib/datasetOnboarding/types";

export interface MetadataWorkflowSubmission {
  baseline: DatasetMetadata;
  update: DatasetMetadataUpdate;
}

export interface MetadataWorkflowJob {
  id: ProcessInstanceId;
  submission?: MetadataWorkflowSubmission;
}

function readWorkflowId(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function shareWorkflowId(
  key: string,
  previousId: ProcessInstanceId | undefined,
  job: MetadataWorkflowJob | null,
): void {
  try {
    const storage = window.localStorage;
    if (job) storage.setItem(key, job.id);
    else if (storage.getItem(key) === previousId) storage.removeItem(key);
  } catch {
    return;
  }
}

export function useMetadataWorkflowJob(
  scope: OnboardingSessionScope | null,
  datasetId: string,
  datasetMetadata: ReturnType<typeof createDatasetMetadataGateway>,
  {
    observeShared = false,
    discover = true,
  }: { observeShared?: boolean; discover?: boolean } = {},
) {
  const key = scope
    ? `${METADATA_WORKFLOW_STORAGE_PREFIX}${JSON.stringify([scope.gatewayOrigin, scope.principalId, datasetId.toLowerCase()])}`
    : null;
  const [record, setRecord] = useState<{
    key: string;
    job: MetadataWorkflowJob;
  } | null>(null);

  useLayoutEffect(() => {
    if (!key) return;
    function restore(id: string | null) {
      const reference = decodeStartResponse({ id });
      if (!reference.ok || !key) return;
      setRecord((current) =>
        current?.key === key && current.job.id === reference.value
          ? current
          : { key, job: { id: reference.value } },
      );
    }

    restore(readWorkflowId(key));
    if (!observeShared) return;

    function syncReference(event: StorageEvent) {
      if (event.key !== key || event.storageArea !== window.localStorage)
        return;
      if (event.newValue !== null) {
        restore(event.newValue);
        return;
      }
      setRecord((current) =>
        current?.key === key && current.job.id === event.oldValue
          ? null
          : current,
      );
    }
    window.addEventListener("storage", syncReference);
    return () => window.removeEventListener("storage", syncReference);
  }, [key, observeShared]);

  const [checkedKey, setCheckedKey] = useState<string | null>(null);
  const job = record?.key === key ? record.job : null;
  const checking = Boolean(discover && key && checkedKey !== key);
  useEffect(() => {
    if (!key || !checking) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(10000),
    ]);
    void datasetMetadata
      .findActiveUpdate(datasetId, signal)
      .catch(() => null)
      .then((id) => {
        if (controller.signal.aborted) return;
        if (id) {
          shareWorkflowId(key, undefined, { id });
          setRecord({ key, job: { id } });
        }
        setCheckedKey(key);
      });
    return () => controller.abort();
  }, [key, datasetId, datasetMetadata, checking]);

  function setJob(job: MetadataWorkflowJob | null) {
    if (!key) return;
    const previousId = record?.key === key ? record.job.id : undefined;
    setRecord(job ? { key, job } : null);
    shareWorkflowId(key, previousId, job);
  }

  return {
    job: checking ? null : job,
    setJob,
    checking,
    recheck: () => setCheckedKey(null),
  };
}
