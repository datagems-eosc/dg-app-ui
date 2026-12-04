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
  permissions: unknown;
}

export type DatasetMetadataUpdate = Omit<
  DatasetMetadata,
  "language" | "country" | "url" | "citeAs" | "permissions"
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
    permissions: data.permissions,
  };
}

type Transport = (
  path: string,
  init: RequestInit,
  policy: AuthRetryPolicy,
) => Promise<Response>;

export function createDatasetMetadataGateway(
  request: Transport,
  principalId: string | null,
) {
  return {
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
    async save(update: DatasetMetadataUpdate, signal: AbortSignal) {
      if (!principalId || !isDatasetId(update.id)) return false;
      // The Gateway persists the first country as a scalar. On dev [] is
      // rejected by the upstream service, while [""] clears the value.
      const body =
        update.country?.length === 0 ? { ...update, country: [""] } : update;
      const response = await request(
        "/dataset/update?f=id",
        { method: "POST", body: JSON.stringify(body), signal },
        { retryOn401: false },
      );
      if (!response.ok) throw await readGatewayError(response);
      const data: unknown = await response.json();
      // The controller returns a dataset. Dev Swagger documents a query result.
      if (isMatchingDataset(data, update.id)) return true;
      return (
        typeof data === "object" &&
        data !== null &&
        "items" in data &&
        Array.isArray(data.items) &&
        data.items.length === 1 &&
        isMatchingDataset(data.items[0], update.id)
      );
    },
  };
}
