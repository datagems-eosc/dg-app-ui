"use client";

import { Button } from "@ui/Button";
import { ErrorMessage } from "@ui/ErrorMessage";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DashboardLayout from "@/components/DashboardLayout";
import DatasetDetailsPageContent from "@/components/DatasetDetailsPage/DatasetDetailsPageContent";
import { APP_ROUTES } from "@/config/appUrls";
import { useFeatureFlag } from "@/contexts/FeatureFlagsContext";
import type { DatasetPlus } from "@/data/dataset";
import { useApi } from "@/hooks/useApi";
import { decodeCallerPermissions } from "@/lib/datasetPermissions/decode";
import {
  canEditDataset,
  datasetPermissionEvidence,
  decideAction,
  PERMISSIONS_FAILED,
  permissionLabelsForDisplay,
  SHARING_WITHOUT_EVIDENCE,
} from "@/lib/datasetPermissions/model";
import { ACCESS_ACTION_NAMES } from "@/lib/datasetPermissions/types";
import {
  type FieldOfScienceCategory,
  fieldOfScienceLabels,
} from "@/lib/fieldsOfScience";
import { GatewayError, ownCopy, type ShownError } from "@/lib/gatewayError";
import { logApiError, logError } from "@/lib/logger";
import { getNavigationUrl } from "@/lib/utils";
import { loadFieldsOfScience } from "@/lib/vocabularyService";

const DATASET_ERROR_MESSAGES = {
  "not-found": "Dataset not found.",
  "no-access": "You don't have access to this dataset.",
  "request-failed": "We couldn't load this dataset.",
  "missing-id": "Dataset ID is required",
  "authentication-required": "Authentication required",
};
const MANAGEMENT_PERMISSIONS = [
  ACCESS_ACTION_NAMES.grant,
  ACCESS_ACTION_NAMES.revoke,
];

type DatasetErrorKind = keyof typeof DATASET_ERROR_MESSAGES;

type DatasetReadState =
  | { owner: string | null; status: "loading" }
  | {
      owner: string;
      status: "success";
      dataset: DatasetPlus;
      canEditMetadata: boolean;
      refreshFailed?: boolean;
    }
  | {
      owner: string;
      status: "error";
      kind: DatasetErrorKind;
      failure?: ShownError;
    };

export default function DatasetDetailsPage() {
  const [request, setRequest] = useState<{
    attempt: number;
    refreshOwner?: string;
  }>({ attempt: 0 });
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const metadataEditEnabled = useFeatureFlag("datasetMetadataEdit");
  const api = useApi();
  const principalId = api.datasetPermissions.scope?.principalId ?? null;
  // Reload on a dataset or account change, or on Try again. Keep the current
  // readers available without binding file selection or scroll to callbacks.
  const getDatasetByIdRef = useRef(api.getDatasetById);
  const readGlobalPermissionsRef = useRef(
    api.datasetPermissions.gateway.readGlobalPermissions,
  );
  useEffect(() => {
    getDatasetByIdRef.current = api.getDatasetById;
    readGlobalPermissionsRef.current =
      api.datasetPermissions.gateway.readGlobalPermissions;
  }, [
    api.getDatasetById,
    api.datasetPermissions.gateway.readGlobalPermissions,
  ]);
  const [read, setRead] = useState<DatasetReadState>({
    owner: null,
    status: "loading",
  });

  // The dataset never waits for the vocabulary: its fields of science show a
  // placeholder until it arrives (null), and show as stored when it cannot be
  // loaded or comes back empty.
  const [fieldsOfScience, setFieldsOfScience] = useState<
    FieldOfScienceCategory[] | null
  >(null);
  useEffect(() => {
    if (!api.hasToken) return;
    let isCancelled = false;
    loadFieldsOfScience(api.getFieldsOfScience).then(
      (categories) => {
        if (!isCancelled) setFieldsOfScience(categories);
      },
      (reason: unknown) => {
        logError("Failed to fetch fields of science", reason);
        if (!isCancelled) setFieldsOfScience([]);
      },
    );
    return () => {
      isCancelled = true;
    };
  }, [api.hasToken, api.getFieldsOfScience]);

  const datasetId = useMemo(() => {
    if (!params?.id || typeof params.id !== "string") {
      return null;
    }
    return params.id;
  }, [params]);

  const owner =
    datasetId && principalId ? JSON.stringify([datasetId, principalId]) : null;

  const refreshMetadata = useCallback(() => {
    if (owner) {
      setRequest(({ attempt }) => ({
        attempt: attempt + 1,
        refreshOwner: owner,
      }));
    }
  }, [owner]);

  useEffect(() => {
    if (!datasetId || !api.hasToken || !principalId || !owner) {
      setRead({ owner: null, status: "loading" });
      return;
    }

    const refreshing = request.refreshOwner === owner;
    let isCancelled = false;
    const controller = new AbortController();

    const fetchDataset = async () => {
      setRead((previous) =>
        refreshing && previous.owner === owner && previous.status === "success"
          ? previous
          : { owner, status: "loading" },
      );

      try {
        const [apiDataset, global] = await Promise.all([
          getDatasetByIdRef.current(
            datasetId,
            [
              "id",
              "code",
              "name",
              "headline",
              "description",
              "license",
              "url",
              "version",
              "fieldOfScience",
              "keywords",
              "datePublished",
              "collections.id",
              "collections.code",
              "collections.name",
              "permissions.browseDataset",
              "permissions.searchDataset",
              "permissions.editDataset",
              "permissions.downloadDatasetFile",
              ...MANAGEMENT_PERMISSIONS.map(
                (name) =>
                  `permissions.${name[0].toLowerCase()}${name.slice(1)}`,
              ),
              "language",
              "country",
              "citeAs",
              "profileRaw",
            ],
            // A late 401 is replayed only for this principal, and never after
            // the read was cancelled (a new user, dataset or unmount).
            { signal: controller.signal, principalId },
          ),
          readGlobalPermissionsRef.current(controller.signal).catch(() => ({
            evidence: PERMISSIONS_FAILED,
          })),
        ]);

        if (isCancelled) return;

        if (!apiDataset || typeof apiDataset !== "object") {
          setRead({ owner, status: "error", kind: "not-found" });
          return;
        }
        const evidence = {
          global: global.evidence,
          datasetContext: datasetPermissionEvidence(
            decodeCallerPermissions(apiDataset.permissions),
            MANAGEMENT_PERMISSIONS,
          ),
        };
        const mayManage =
          decideAction("grant", evidence) === "allowed" ||
          decideAction("revoke", evidence) === "allowed";
        const mappedDataset = mapApiDatasetToDatasetPlus(apiDataset);
        mappedDataset.permissions = mappedDataset.permissions?.filter(
          (name) => name !== "Manage",
        );
        if (mayManage)
          mappedDataset.permissions = [
            ...(mappedDataset.permissions ?? []),
            "Manage",
          ];
        if (isCancelled) return;
        setRead({
          owner,
          status: "success",
          dataset: mappedDataset,
          canEditMetadata:
            mappedDataset.id?.toLowerCase() === datasetId.toLowerCase() &&
            canEditDataset(apiDataset.permissions, global.evidence),
        });
      } catch (err) {
        if (isCancelled) return;
        logApiError("fetchDataset", err, { datasetId });
        const status =
          err instanceof GatewayError ? err.details.status : undefined;
        const kind =
          status === 404
            ? "not-found"
            : status === 403
              ? "no-access"
              : "request-failed";
        const failure =
          kind === "request-failed"
            ? ownCopy(err, DATASET_ERROR_MESSAGES["request-failed"])
            : undefined;
        setRead((previous) => {
          if (
            refreshing &&
            previous.status === "success" &&
            previous.owner === owner &&
            status !== 401 &&
            status !== 403 &&
            status !== 404
          ) {
            return { ...previous, refreshFailed: true };
          }
          return { owner, status: "error", kind, failure };
        });
      }
    };

    fetchDataset();

    return () => {
      isCancelled = true;
      controller.abort();
    };
  }, [request, datasetId, principalId, owner, api.hasToken]);

  const errorKind: DatasetErrorKind | null = !datasetId
    ? "missing-id"
    : !api.hasToken || !principalId
      ? "authentication-required"
      : read.owner === owner && read.status === "error"
        ? read.kind
        : null;
  const error = errorKind ? DATASET_ERROR_MESSAGES[errorKind] : null;
  const readFailure =
    read.owner === owner && read.status === "error" ? read.failure : undefined;
  const readDataset =
    read.owner === owner && read.status === "success" ? read.dataset : null;
  const dataset = useMemo(
    () =>
      readDataset?.fieldOfScience
        ? {
            ...readDataset,
            fieldOfScience: fieldOfScienceLabels(
              readDataset.fieldOfScience,
              fieldsOfScience ?? [],
            ),
          }
        : readDataset,
    [readDataset, fieldsOfScience],
  );
  const isLoading =
    !error && (read.owner !== owner || read.status === "loading");

  if (isLoading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center h-96">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
            <p className="text-gray-600">Loading dataset...</p>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  if (error || !dataset) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center h-96 p-6">
          <div className="text-center">
            <h1 className="text-H2-24-semibold text-gray-900 mb-2">
              {error ? (
                <ErrorMessage error={readFailure ?? { text: error }} />
              ) : (
                "Dataset Not Found"
              )}
            </h1>
            {errorKind === "request-failed" && (
              <Button
                onClick={() =>
                  setRequest(({ attempt }) => ({ attempt: attempt + 1 }))
                }
              >
                Try again
              </Button>
            )}
            <Button
              onClick={() => router.push(getNavigationUrl(APP_ROUTES.BROWSE))}
            >
              Go to Browse
            </Button>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const returnTo = searchParams.get("returnTo");

  return (
    <DashboardLayout>
      {read.status === "success" && read.refreshFailed && (
        <div
          role="alert"
          className="flex items-center gap-3 px-6 py-3 text-body-14-regular text-slate-850"
        >
          <span>Couldn&apos;t refresh the dataset.</span>
          <Button size="sm" variant="outline" onClick={refreshMetadata}>
            Reload
          </Button>
        </div>
      )}
      <DatasetDetailsPageContent
        key={owner}
        dataset={dataset}
        fieldsOfSciencePending={fieldsOfScience === null}
        returnToRoles={returnTo === "settings-roles"}
        onRefreshMetadata={
          metadataEditEnabled &&
          read.status === "success" &&
          read.canEditMetadata
            ? refreshMetadata
            : undefined
        }
      />
    </DashboardLayout>
  );
}

function mapApiDatasetToDatasetPlus(api: unknown): DatasetPlus {
  if (typeof api !== "object" || api === null) {
    throw new Error("Invalid dataset data");
  }

  const obj = api as Record<string, unknown>;
  const collections = Array.isArray(obj.collections)
    ? obj.collections
        .map((c) => {
          if (typeof c === "object" && c !== null && "name" in c && "id" in c) {
            return {
              id: String((c as Record<string, unknown>).id ?? ""),
              name: String((c as Record<string, unknown>).name),
              code: String((c as Record<string, unknown>).code ?? ""),
            };
          }
          return undefined;
        })
        .filter(
          (c): c is { id: string; name: string; code: string } =>
            !!c && typeof c.id === "string" && typeof c.name === "string",
        )
    : [];

  let fieldOfScience: string[] | undefined;
  if (obj.fieldOfScience) {
    if (Array.isArray(obj.fieldOfScience)) {
      fieldOfScience = obj.fieldOfScience.map(String);
    } else if (typeof obj.fieldOfScience === "string") {
      fieldOfScience = [obj.fieldOfScience];
    }
  }

  let keywords: string[] | undefined;
  if (obj.keywords) {
    if (Array.isArray(obj.keywords)) {
      keywords = obj.keywords.map(String);
    } else if (typeof obj.keywords === "string") {
      keywords = [obj.keywords];
    }
  }

  // Arrays are objects, so the previous `typeof permissions === "object"`
  // check made the array branch unreachable and a real Gateway response
  // decoded to no permissions at all. The decoder handles the array shape
  // first and keeps the legacy object shape as compatibility input. An
  // undefined result means "no readable evidence" and stays undefined: it is
  // not the same as an empty list, and neither becomes an invented role.
  const permissionLabels = permissionLabelsForDisplay(
    decodeCallerPermissions(obj.permissions),
  );

  return {
    id: String(obj.id ?? ""),
    title: String(obj.name ?? obj.code ?? "Untitled"),
    category: collections.length > 0 ? "Weather" : "Math",
    // Publication is deliberately absent rather than guessed. This page reads
    // no group semantics and no dataset grants, and the caller's own Browse
    // permission says nothing about whether the Everyone audience has any.
    sharing: SHARING_WITHOUT_EVIDENCE.state,
    headline: typeof obj.headline === "string" ? obj.headline : undefined,
    description: String(obj.description ?? ""),
    size: "",
    lastUpdated: "",
    tags: [],
    collections,
    license: obj.license ? String(obj.license) : undefined,
    fieldOfScience,
    datePublished:
      typeof obj.datePublished === "string" ? obj.datePublished : undefined,
    keywords,
    url: obj.url ? String(obj.url) : undefined,
    version: obj.version ? String(obj.version) : undefined,
    permissions: permissionLabels,
    language: obj.language ? String(obj.language) : undefined,
    country: obj.country ? String(obj.country) : undefined,
    citation: obj.citeAs ? String(obj.citeAs) : undefined,
    profileRaw: obj.profileRaw ?? null,
  };
}
