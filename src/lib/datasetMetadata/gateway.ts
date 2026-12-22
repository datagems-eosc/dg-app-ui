import {
  decodeProcessSnapshot,
  decodeStartResponse,
} from "@/lib/datasetOnboarding/decode";
import { readGatewayError } from "@/lib/gatewayError";
import type { AuthRetryPolicy } from "@/lib/utils";

const METADATA_PROCESS_ID = "40bafc09-ffdd-4b21-a11d-adc2f886fcf7";

export function isMetadataUpdate(
  snapshot: { processDefinitionId?: string; datasetId?: string },
  datasetId: string,
) {
  return (
    snapshot.processDefinitionId?.toLowerCase() === METADATA_PROCESS_ID &&
    snapshot.datasetId?.toLowerCase() === datasetId.toLowerCase()
  );
}

const metadataFields = [
  "id",
  "name",
  "headline",
  "description",
  "keywords",
  "fieldOfScience",
  "license",
  "language",
  "country",
  "url",
  "citeAs",
  "permissions.editDataset",
];

export interface DatasetMetadata {
  id: string;
  name: string;
  headline: string;
  description: string;
  keywords: string[];
  fieldOfScience: string[];
  license: string;
  language: string[];
  country: string[];
  url: string;
  citeAs: string;
  permissions: unknown;
}

export type DatasetMetadataUpdate = Omit<DatasetMetadata, "permissions">;

export function isDatasetId(value: string): boolean {
  return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}

function isMatchingDataset(
  value: unknown,
  id: string,
): value is Record<string, unknown> & { id: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    value.id.toLowerCase() === id.toLowerCase()
  );
}

function text(value: unknown): string {
  if (value == null) return "";
  if (typeof value !== "string") throw new Error("Invalid dataset metadata");
  return value;
}

function list(value: unknown, allowLegacyString = false): string[] {
  if (value == null) return [];
  if (typeof value === "string" && allowLegacyString) return [value];
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === "string")
  ) {
    throw new Error("Invalid dataset metadata");
  }
  return value;
}

function readMetadata(
  data: Record<string, unknown> & { id: string },
): DatasetMetadata {
  const rawCountry = data.country;
  // The Gateway wraps its scalar country, including an absent or cleared value.
  const country =
    Array.isArray(rawCountry) &&
    rawCountry.length === 1 &&
    (rawCountry[0] === null || rawCountry[0] === "")
      ? []
      : list(rawCountry);
  return {
    id: data.id,
    name: text(data.name),
    headline: text(data.headline),
    description: text(data.description),
    keywords: list(data.keywords, true),
    fieldOfScience: list(data.fieldOfScience, true),
    license: text(data.license),
    language: list(data.language),
    country,
    url: text(data.url),
    citeAs: text(data.citeAs),
    permissions: data.permissions,
  };
}

type Transport = (
  path: string,
  init: RequestInit,
  policy: AuthRetryPolicy,
) => Promise<Response>;

export interface MetadataWorkflowFieldError {
  field: string;
  message: string;
}

export class MetadataWorkflowValidationError extends Error {
  constructor(readonly fieldErrors: readonly MetadataWorkflowFieldError[]) {
    super("Metadata validation failed");
  }
}

async function workflowFieldErrors(response: Response) {
  const envelope: {
    code?: unknown;
    visibility?: unknown;
    context?: { errors?: unknown };
  } | null = await response.json().catch(() => null);
  if (
    envelope?.code !== 102 ||
    envelope.visibility !== "user" ||
    !Array.isArray(envelope.context?.errors)
  )
    return [];
  return envelope.context.errors.filter(
    (issue): issue is MetadataWorkflowFieldError =>
      typeof issue?.field === "string" &&
      issue.field.trim() !== "" &&
      typeof issue.message === "string" &&
      issue.message.trim() !== "",
  );
}

export function createDatasetMetadataGateway(
  request: Transport,
  principalId: string | null,
) {
  return {
    async findActiveUpdate(id: string, signal: AbortSignal) {
      if (!principalId || !isDatasetId(id)) return null;
      const response = await request(
        "/workflow-process/query",
        {
          method: "POST",
          signal,
          body: JSON.stringify({
            datasetIds: [id],
            project: { fields: ["id", "processId", "dataset.id", "status"] },
            order: { items: ["-createdAt"] },
            page: { offset: 0, size: 10 },
          }),
        },
        { retryOn401: false },
      );
      if (!response.ok) throw await readGatewayError(response);
      const body: unknown = await response.json();
      if (
        !body ||
        typeof body !== "object" ||
        !("items" in body) ||
        !Array.isArray(body.items)
      )
        return null;
      for (const row of body.items) {
        const decoded = decodeProcessSnapshot(row);
        if (!decoded.ok) continue;
        const run = decoded.value;
        if (
          isMetadataUpdate(run, id) &&
          run.status.kind === "known" &&
          run.status.code === 0
        )
          return run.processInstanceId;
      }
      return null;
    },
    async startUpdate(update: DatasetMetadataUpdate, signal: AbortSignal) {
      if (!principalId || !isDatasetId(update.id)) {
        throw new Error("Dataset metadata update is unavailable");
      }
      const response = await request(
        "/workflow-process/update-metadata?f=Id",
        { method: "POST", body: JSON.stringify(update), signal },
        { retryOn401: false },
      );
      if (response.status === 400) {
        const issues = await workflowFieldErrors(response.clone());
        if (issues.length) throw new MetadataWorkflowValidationError(issues);
      }
      if (!response.ok) throw await readGatewayError(response);
      const result = decodeStartResponse(await response.json());
      if (!result.ok) throw new Error("Missing metadata update process ID");
      return result.value;
    },
    async read(id: string, signal: AbortSignal) {
      if (!principalId || !isDatasetId(id)) return null;
      const fields = new URLSearchParams(
        metadataFields.map((field) => ["f", field]),
      );
      const response = await request(
        `/dataset/${encodeURIComponent(id)}?${fields}`,
        { method: "GET", signal },
        { retryOn401: false },
      );
      if (!response.ok) throw await readGatewayError(response);
      const data: unknown = await response.json();
      return isMatchingDataset(data, id) ? readMetadata(data) : null;
    },
  };
}
