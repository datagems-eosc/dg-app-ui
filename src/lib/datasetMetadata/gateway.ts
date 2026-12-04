import { decodeStartResponse } from "@/lib/datasetOnboarding/decode";
import { readGatewayError } from "@/lib/gatewayError";
import type { AuthRetryPolicy } from "@/lib/utils";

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
  "datePublished",
  "url",
  "citeAs",
  "doi",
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
  datePublished: string;
  language: string[];
  country: string[];
  url: string;
  citeAs: string;
  doi?: string;
  permissions: unknown;
}

export type DatasetMetadataUpdate = Omit<
  DatasetMetadata,
  "language" | "country" | "url" | "citeAs" | "doi" | "permissions"
> &
  Partial<Pick<DatasetMetadata, "language" | "country" | "url" | "citeAs">>;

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
  const datePublished = text(data.datePublished);
  const rawCountry = data.country;
  // The Gateway wraps its scalar country, including an absent or cleared value.
  const country =
    Array.isArray(rawCountry) &&
    rawCountry.length === 1 &&
    (rawCountry[0] === null || rawCountry[0] === "")
      ? []
      : list(rawCountry);
  if (
    datePublished &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(datePublished) ||
      !Number.isFinite(Date.parse(datePublished)) ||
      new Date(datePublished).toISOString().slice(0, 10) !== datePublished)
  ) {
    throw new Error("Invalid dataset publication date");
  }

  return {
    id: data.id,
    name: text(data.name),
    headline: text(data.headline),
    description: text(data.description),
    keywords: list(data.keywords, true),
    fieldOfScience: list(data.fieldOfScience, true),
    license: text(data.license),
    datePublished,
    language: list(data.language),
    country,
    url: text(data.url),
    citeAs: text(data.citeAs),
    ...(typeof data.doi === "string" && { doi: data.doi }),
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
    async startUpdate(
      update: DatasetMetadataUpdate,
      current: DatasetMetadata,
      signal: AbortSignal,
    ) {
      if (!principalId || !isDatasetId(update.id)) {
        throw new Error("Dataset metadata update is unavailable");
      }
      const {
        country = current.country,
        language = current.language,
        url = current.url,
        citeAs = current.citeAs,
        ...required
      } = update;
      const body = {
        ...required,
        ...(country.length && { country }),
        ...(language.length && { language }),
        ...(url && { url }),
        ...(citeAs && { citeAs }),
        ...(current.doi && { doi: current.doi }),
      };
      const response = await request(
        "/workflow-process/update-metadata",
        { method: "POST", body: JSON.stringify(body), signal },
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
        // The editor rechecks access after a same-account refresh. A transport
        // logout here would navigate away from an unfinished draft.
        { retryOn401: false },
      );
      if (!response.ok) throw await readGatewayError(response);
      const data: unknown = await response.json();
      return isMatchingDataset(data, id) ? readMetadata(data) : null;
    },
  };
}
