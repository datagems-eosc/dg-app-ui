"use client";

import { useLayoutEffect, useState } from "react";
import type { DatasetMetadataUpdate } from "@/lib/datasetMetadata/gateway";
import { decodeStartResponse } from "@/lib/datasetOnboarding/decode";
import {
  getBrowserSessionStorage,
  type OnboardingSessionScope,
} from "@/lib/datasetOnboarding/recovery";
import type { ProcessInstanceId } from "@/lib/datasetOnboarding/types";

export interface MetadataWorkflowJob {
  id: ProcessInstanceId;
  expected?: DatasetMetadataUpdate;
}

export function useMetadataWorkflowJob(
  scope: OnboardingSessionScope | null,
  datasetId: string,
) {
  const key = scope
    ? `metadata-update:${JSON.stringify([scope.gatewayOrigin, scope.principalId, datasetId.toLowerCase()])}`
    : null;
  const [record, setRecord] = useState<{
    key: string;
    job: MetadataWorkflowJob;
  } | null>(null);

  useLayoutEffect(() => {
    if (!key) return;
    try {
      const stored = getBrowserSessionStorage()?.getItem(key);
      const reference = decodeStartResponse({ id: stored });
      if (reference.ok) setRecord({ key, job: { id: reference.value } });
    } catch {
      // A blocked browser store still allows monitoring while mounted.
    }
  }, [key]);

  function setJob(job: MetadataWorkflowJob | null) {
    if (!key) return;
    setRecord(job ? { key, job } : null);
    try {
      const storage = getBrowserSessionStorage();
      if (job) storage?.setItem(key, job.id);
      else storage?.removeItem(key);
    } catch {
      // The reference is still available in this mounted view.
    }
  }

  return { job: record?.key === key ? record.job : null, setJob };
}
