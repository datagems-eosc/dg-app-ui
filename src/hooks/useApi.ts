"use client";

import { useSession } from "next-auth/react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApiErrorMessage } from "@/lib/apiErrors";
import type {
  ConversationDatasetLink,
  ConversationDatasetLinks,
  ConversationDatasetPatchItem,
} from "@/lib/chatSelection/conversationSelection";
import {
  type DatasetFeatures,
  type FeaturesUnread,
  featuresFromBody,
  featuresUnread,
} from "@/lib/datasetFeatures";
import { createDatasetMetadataGateway } from "@/lib/datasetMetadata/gateway";
import {
  createDatasetAccessReader,
  type DatasetAccessReader,
} from "@/lib/datasetOnboarding/access";
import {
  createOnboardingGateway,
  type OnboardingGateway,
  type OnboardingTransport,
} from "@/lib/datasetOnboarding/gateway";
import {
  createDatasetPermissionsGateway,
  type DatasetPermissionsGateway,
  type DatasetPermissionsTransport,
} from "@/lib/datasetPermissions/gateway";
import {
  type DatasetRecommendationsResult,
  RECOMMENDATION_COUNT,
  RECOMMENDATION_QUERY,
  recommendationsFromBody,
  recommendationsFromStatus,
} from "@/lib/datasetRecommendations";
import { publicEnv } from "@/lib/env";
import type { UserFavorite } from "@/lib/favorites";
import {
  type GatewayError,
  gatewayErrorFromNetworkFailure,
  gatewayErrorFromResponse,
  isNetworkFailure,
  namesDataLocations,
  readGatewayError,
  reportGatewayError,
} from "@/lib/gatewayError";
import { classifyIntent as classifyIntentRequest } from "@/lib/intentRouting/gateway";
import type { ClassificationOutcome } from "@/lib/intentRouting/types";
import {
  logApiError,
  logApiRequest,
  logApiResponse,
  logWarn,
} from "@/lib/logger";
import {
  createPowerSearchGateway,
  type PowerSearchGateway,
} from "@/lib/powerSearch/gateway";
import { readablePrincipalId } from "@/lib/sessionPrincipal";
import { createProfileApi } from "@/lib/userProfile";
import {
  type AuthRetryPolicy,
  fetchWithAuth,
  getApiBaseUrl,
  getLogoutUrl,
  isFetchRejection,
} from "@/lib/utils";
import type { ContextGrant } from "@/types/contextGrants";
import type {
  UserGroupLookup,
  UserGroupQueryResult,
  UserLookup,
  UserQueryResult,
} from "@/types/userDirectory";
import type { UserSettings, UserSettingsPersist } from "@/types/userSettings";

/**
 * Whether this session can be used for dataset-onboarding feature requests,
 * and if not, why. The distinctions matter to the consumer: "loading" is not
 * "signed out", and a stored recovery reference may only be cleared on the
 * latter.
 */
export type OnboardingAuthAvailability =
  | "loading"
  | "unauthenticated"
  /** Authenticated, but the session reports an error such as a failed refresh. */
  | "session-error"
  /** Authenticated without an access token; nothing can be sent. */
  | "credentials-unavailable"
  /** Authenticated with a token, but no usable stable `user.id`. */
  | "identity-unavailable"
  | "available";

/** Identity and environment one onboarding scope belongs to. */
export interface OnboardingScope {
  readonly principalId: string;
  readonly gatewayOrigin: string;
}

export interface DatasetOnboardingBinding {
  readonly auth: OnboardingAuthAvailability;
  /** Non-null only when `auth === "available"`. */
  readonly scope: OnboardingScope | null;
  /**
   * The accepted adapter, bound to this session's transport. It deliberately
   * exposes no token: callers get operations, not credentials.
   */
  readonly gateway: OnboardingGateway;
  /**
   * Scoped read-only dataset metadata, for confirming that a dataset can
   * actually be read before the processing view offers to open it (task 5.3).
   *
   * It is bound to the *same* captured transport as `gateway` above, so it
   * inherits the feature's principal-checked 401 policy rather than the generic
   * `getDatasetById` default. It is an additional member: no existing operation
   * or default behaviour changes.
   */
  readonly readDataset: DatasetAccessReader["readDataset"];
}

/** Identity and environment one dataset-permissions scope belongs to. */
export interface DatasetPermissionsPrincipalScope {
  readonly principalId: string;
  readonly gatewayOrigin: string;
}

export interface DatasetPermissionsBinding {
  /** Reuses the onboarding availability vocabulary; the conditions are identical. */
  readonly auth: OnboardingAuthAvailability;
  /** Non-null only when `auth === "available"`. */
  readonly scope: DatasetPermissionsPrincipalScope | null;
  readonly credentialVersion: number;
  /**
   * The accepted `lib/datasetPermissions` adapter bound to this session's
   * transport. It exposes operations, never the token, and it is memoised on
   * the members below rather than on the containing object, which `useApi()`
   * re-creates every render.
   */
  readonly gateway: DatasetPermissionsGateway;
}

type VocabularyReadOptions = AuthRetryPolicy & { signal?: AbortSignal };

/**
 * The configured API base is the environment identity — the whole base, not
 * just its origin, because two deployments can differ only by path. Trailing
 * slashes are normalised so `…/api` and `…/api/` are one environment rather
 * than two.
 */
const normalizeGatewayEnvironment = (baseUrl: string): string =>
  baseUrl.trim().replace(/\/+$/, "");

const gatewayRequestUrl = (baseUrl: string, endpoint: string): string => {
  if (!baseUrl) throw new Error("The Gateway URL is not configured.");
  return `${baseUrl}/gw/api${endpoint}`;
};

const failedRequest = async (
  operation: string,
  response: Response,
  context?: Record<string, unknown>,
): Promise<GatewayError> =>
  reportGatewayError(operation, await readGatewayError(response), context);

const warnQueryRecommendationsUnavailable: typeof reportGatewayError = (
  _operation,
  error,
  context,
) => {
  logWarn("Query recommendations unavailable", {
    status: error.details.status,
    ...context,
  });
  return error;
};

export function useApi() {
  const { data: session, status: sessionStatus } = useSession();
  const token = session?.accessToken;
  const hasToken = !!token;
  const baseUrl = useMemo(() => getApiBaseUrl(), []);

  const sessionError = session?.error;
  const principalId = readablePrincipalId(session?.user?.id);
  const [credentials, setCredentials] = useState({ token, version: 0 });
  if (credentials.token !== token) {
    setCredentials({ token, version: credentials.version + 1 });
  }
  const credentialVersion = credentials.version;

  // Publish refreshed credentials before request effects run. A callback
  // retained by an earlier account must never send the new account's token.
  const credentialsRef = useRef({ token, principalId });
  useLayoutEffect(() => {
    credentialsRef.current = { token, principalId };
  }, [token, principalId]);

  // Identity resolves only when all four conditions hold. A missing or blank
  // id is never substituted with an email, a display name or claims decoded
  // from the bearer token: those are not stable application principals.
  const authAvailability: OnboardingAuthAvailability =
    sessionStatus === "loading"
      ? "loading"
      : sessionStatus === "unauthenticated"
        ? "unauthenticated"
        : sessionError
          ? "session-error"
          : !hasToken
            ? "credentials-unavailable"
            : principalId === null
              ? "identity-unavailable"
              : "available";

  const makeRequest = useCallback(
    async (
      endpoint: string,
      options: RequestInit = {},
      /**
       * Local 401 policy for this one call. It is never serialised into the
       * request: it is forwarded as `fetchWithAuth`'s own third argument,
       * beside the `RequestInit`, not merged into it. Existing callers omit it
       * and keep the transport's default refresh/retry behaviour.
       */
      policy?: AuthRetryPolicy,
      reportNetworkFailure: typeof reportGatewayError = reportGatewayError,
    ): Promise<Response> => {
      const { token, principalId: currentPrincipalId } = credentialsRef.current;
      if (!hasToken || !token || principalId !== currentPrincipalId) {
        throw new Error(ApiErrorMessage.NO_AUTH_TOKEN);
      }

      const url = gatewayRequestUrl(baseUrl, endpoint);
      const isFormData = options.body instanceof FormData;
      const headers: Record<string, string> = {
        "Cache-Control": "no-cache, no-store, must-revalidate",
        Pragma: "no-cache",
        Expires: "0",
      };
      if (!isFormData) {
        headers["Content-Type"] = "application/json";
      }
      if (options.headers) {
        Object.assign(headers, options.headers);
      }
      headers.Authorization = `Bearer ${token}`;
      headers.oauth2 = token;

      try {
        return await fetchWithAuth(
          url,
          {
            ...options,
            headers,
          },
          policy,
        );
      } catch (error) {
        // No response at all: user copy instead of "Failed to fetch". Only a
        // rejection from fetch itself counts; a TypeError from the code around
        // it is a bug and a local abort is a cancellation, both rethrown as
        // they are. Only the cause's name is logged: fetch also rejects with a
        // TypeError for a request it refused to send, and the endpoint tells
        // which one.
        if (isFetchRejection(error) && isNetworkFailure(error)) {
          throw reportNetworkFailure(
            "request",
            gatewayErrorFromNetworkFailure(error),
            { endpoint, cause: error.name },
          );
        }
        throw error;
      }
    },
    [hasToken, baseUrl, principalId],
  );

  // -------------------------------------------------------------------------
  // Dataset onboarding (UI #333) — the single integration seam
  // -------------------------------------------------------------------------
  //
  // This member composes the accepted `lib/datasetOnboarding` adapter over the
  // private `makeRequest` above, so the feature reuses the existing bearer
  // token, `/gw/api` prefix and headers rather than growing a second client.
  // It adds no workflow interpretation, no storage and no polling: those
  // belong to the feature's own hooks.
  //
  // `useApi()` returns a fresh containing object on every render. Consumers
  // must depend on *this* member, which is memoised, not on the object holding
  // it.

  const gatewayOrigin = useMemo(
    () => normalizeGatewayEnvironment(baseUrl),
    [baseUrl],
  );

  const datasetMetadata = useMemo(
    () =>
      createDatasetMetadataGateway(
        makeRequest,
        authAvailability === "available" ? principalId : null,
      ),
    [authAvailability, makeRequest, principalId],
  );

  const datasetOnboarding = useMemo<DatasetOnboardingBinding>(() => {
    const scope: OnboardingScope | null =
      authAvailability === "available" && principalId !== null
        ? { principalId, gatewayOrigin }
        : null;

    const transport: OnboardingTransport = (path, init) => {
      if (scope === null) {
        // No resolved identity: the operation is refused here, before any
        // request is built. The adapter turns this into a failed read or an
        // unknown start, which is the honest answer — we never reached the
        // Gateway, so we know nothing about the process.
        return Promise.reject(new Error(ApiErrorMessage.NO_AUTH_TOKEN));
      }

      const method = (init.method ?? "GET").toUpperCase();
      const isRead = method === "GET" || method === "HEAD";

      return makeRequest(
        path,
        init,
        isRead
          ? // One ordinary refresh/retry, but only for the principal that
            // started the read. A refreshed token is not by itself evidence
            // that the same person is still signed in.
            { retryOn401: true, expectedPrincipalId: scope.principalId }
          : // A mutation is never replayed by the transport. Not because a 401
            // start may have persisted something — the accepted mapping treats
            // 400 and 401 as rejections raised before the action body runs —
            // but because resubmission has to stay the caller's decision. The
            // transport sees only a status; the adapter is what separates a
            // definite rejection from an uncertain outcome such as 403 or a
            // lost response, and only those uncertain ones are dangerous to
            // repeat. Refreshing and resending here would take that
            // classification away from the caller entirely.
            { retryOn401: false },
      );
    };

    return {
      auth: authAvailability,
      scope,
      gateway: createOnboardingGateway(transport),
      // Same `transport` closure as the gateway above — same auth, same prefix,
      // same 401 policy, same refusal when no identity is resolved.
      readDataset: createDatasetAccessReader(transport).readDataset,
    };
  }, [makeRequest, authAvailability, principalId, gatewayOrigin]);

  // -------------------------------------------------------------------------
  // Dataset group access (UI #321) — the permission feature's only transport
  // -------------------------------------------------------------------------
  //
  // A second narrow seam over the same private `makeRequest`, for the same
  // reason as the onboarding one above: the feature reuses the existing bearer
  // token, `/gw/api` prefix and headers instead of growing its own client. It
  // is deliberately *not* the onboarding binding — the two features classify
  // responses differently and must not share a policy by accident — and it
  // changes no existing member. The legacy `queryUserGroups`,
  // `getGroupDatasetGrants`, `assignGroupDatasetGrant`,
  // `unassignGroupDatasetGrant` and every individual-user and collection helper
  // keep their behaviour exactly; nothing here is routed through them.
  //
  // Two rules the binding owns, rather than the adapter:
  //
  //  - **no resolved identity, no request.** The transport rejects before a URL
  //    is built, so the adapter reports a failed read or an uncertain write —
  //    honest in both cases, because nothing reached the Gateway;
  //  - **the captured principal travels with the policy.** The adapter asks for
  //    principal-verified refresh on reads and `retryOn401: false` on
  //    mutations; a call that arrives with no policy at all is treated as the
  //    mutation case, because that is the direction that cannot cause an
  //    unintended second write.

  const datasetPermissionScope = useMemo<
    Omit<DatasetPermissionsBinding, "credentialVersion">
  >(() => {
    const scope: DatasetPermissionsPrincipalScope | null =
      authAvailability === "available" && principalId !== null
        ? { principalId, gatewayOrigin }
        : null;

    const transport: DatasetPermissionsTransport = (path, init, policy) => {
      if (scope === null) {
        return Promise.reject(new Error(ApiErrorMessage.NO_AUTH_TOKEN));
      }
      // `init.signal` travels untouched: `fetchWithAuth` honours it, including
      // in the gaps around a refresh, so a read abandoned by a scope change is
      // actually abandoned rather than left to land on a replaced owner.
      return makeRequest(path, init, policy ?? { retryOn401: false });
    };

    return {
      auth: authAvailability,
      scope,
      // The captured principal is what makes a refreshed token usable for reads
      // *only* while it still belongs to the account that started them.
      gateway: createDatasetPermissionsGateway(
        transport,
        scope === null ? {} : { expectedPrincipalId: scope.principalId },
      ),
    };
  }, [makeRequest, authAvailability, principalId, gatewayOrigin]);
  const datasetPermissions = useMemo(
    () => ({ ...datasetPermissionScope, credentialVersion }),
    [datasetPermissionScope, credentialVersion],
  );

  const profileApi = useMemo(
    () =>
      createProfileApi(async (path, init) => {
        if (!principalId || authAvailability !== "available")
          throw new Error(ApiErrorMessage.NO_AUTH_TOKEN);
        return makeRequest(
          path,
          init,
          init.method === "GET"
            ? { expectedPrincipalId: principalId, signOutOnFailure: false }
            : { retryOn401: false },
          (_, failure) => reportGatewayError("userProfile", failure),
        );
      }),
    [makeRequest, principalId, authAvailability],
  );
  const powerSearchGateway = useMemo<PowerSearchGateway>(
    () =>
      // A run refused with 401 has not started: the Gateway checks and
      // exchanges the token before forwarding it. So an expired token is
      // renewed and the run sent again once, as long as the session still
      // belongs to the same user.
      createPowerSearchGateway((path, init) =>
        makeRequest(
          path,
          init,
          principalId === null
            ? { retryOn401: false }
            : init.method === "GET"
              ? { expectedPrincipalId: principalId }
              : { expectedPrincipalId: principalId, signOutOnFailure: false },
        ),
      ),
    [makeRequest, principalId],
  );

  const queryDatasets = useCallback(
    async (
      payload: any,
      read?: { signal: AbortSignal; principalId: string },
    ): Promise<any> => {
      logApiRequest("queryDatasets", {
        endpoint: "/dataset/query",
      });

      const response = await makeRequest(
        "/dataset/query",
        {
          method: "POST",
          body: JSON.stringify(payload),
          headers: {
            "X-Request-Type": "queryDatasets",
          },
          signal: read?.signal,
        },
        read && { expectedPrincipalId: read.principalId },
      );

      if (!response.ok) {
        throw await failedRequest("queryDatasets", response);
      }

      const result = await response.json();
      logApiResponse("queryDatasets", {
        count: result.count,
        itemsCount: result.items?.length,
      });
      return result;
    },
    [makeRequest],
  );

  const queryCollections = useCallback(
    async (payload: any): Promise<any> => {
      logApiRequest("queryCollections", {
        endpoint: "/collection/query",
      });

      const response = await makeRequest("/collection/query", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: {
          "X-Request-Type": "queryCollections",
        },
      });

      if (!response.ok) {
        throw await failedRequest("queryCollections", response);
      }

      const result = await response.json();
      logApiResponse("queryCollections", {
        count: result.count,
        itemsCount: result.items?.length,
      });
      return result;
    },
    [makeRequest],
  );

  const queryUserCollections = useCallback(
    async (payload: any): Promise<any> => {
      logApiRequest("queryUserCollections", {
        endpoint: "/collection/query",
      });

      const response = await makeRequest("/collection/query", {
        method: "POST",
        body: JSON.stringify(payload),
        headers: {
          "X-Request-Type": "queryUserCollections",
        },
      });

      if (!response.ok) {
        throw await failedRequest("queryUserCollections", response);
      }

      const res = await response.json();
      logApiResponse("queryUserCollections", {
        count: res.count,
        itemsCount: res.items?.length,
      });
      return res;
    },
    [makeRequest],
  );

  const persistCollection = useCallback(
    async (name: string, existing?: { id: string; code: string }) => {
      const code =
        existing?.code ??
        (name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 50)
          .replace(/^-|-$/g, "") ||
          crypto.randomUUID());
      const action = existing ? "renameCollection" : "createUserCollection";
      logApiRequest(action, { endpoint: "/collection/persist" });
      const response = await makeRequest(
        "/collection/persist?f=id&f=name&f=code",
        {
          method: "POST",
          body: JSON.stringify({ id: existing?.id, name, code }),
          headers: {
            "X-Request-Type": existing
              ? "renameCollection"
              : "createCollection",
          },
        },
      );
      if (!response.ok) throw await failedRequest(action, response);
      const result = await response.json();
      if (!result?.id || (existing && result.id !== existing.id))
        throw new Error("Invalid saved collection");
      logApiResponse(action, { collectionId: result.id });
      return result;
    },
    [makeRequest],
  );
  const createUserCollection = useCallback(
    (name: string) => persistCollection(name),
    [persistCollection],
  );
  const renameCollection = useCallback(
    (id: string, name: string, code: string) =>
      persistCollection(name, { id, code }),
    [persistCollection],
  );

  const addDatasetToUserCollection = useCallback(
    async (
      collectionId: string,
      datasetId: string,
      signal?: AbortSignal,
    ): Promise<any> => {
      signal?.throwIfAborted();
      logApiRequest("addDatasetToCollection", {
        endpoint: `/collection/${collectionId}/dataset/${datasetId}`,
        collectionId,
        datasetId,
      });

      const response = await makeRequest(
        `/collection/${collectionId}/dataset/${datasetId}?f=id&f=name&f=datasets.id&f=datasets.name`,
        {
          method: "POST",
          headers: {
            "X-Request-Type": "addDatasetToCollection",
          },
        },
        signal ? { retryOn401: false } : undefined,
      );

      if (!response.ok) {
        throw await failedRequest("addDatasetToCollection", response, {
          collectionId,
          datasetId,
        });
      }

      const result = await response.json();
      logApiResponse("addDatasetToCollection", { collectionId, datasetId });
      return result;
    },
    [makeRequest],
  );

  const removeDatasetFromUserCollection = useCallback(
    async (collectionId: string, datasetId: string): Promise<any> => {
      logApiRequest("removeDatasetFromCollection", {
        endpoint: `/collection/${collectionId}/dataset/${datasetId}`,
        collectionId,
        datasetId,
      });

      const response = await makeRequest(
        `/collection/${collectionId}/dataset/${datasetId}?f=id`,
        {
          method: "DELETE",
          headers: {
            "X-Request-Type": "removeDatasetFromCollection",
          },
        },
      );

      if (!response.ok) {
        throw await failedRequest("removeDatasetFromCollection", response, {
          collectionId,
          datasetId,
        });
      }

      const result = await response.json();
      logApiResponse("removeDatasetFromCollection", {
        collectionId,
        datasetId,
      });
      return result;
    },
    [makeRequest],
  );

  const getCollectionGrants = useCallback(
    async (collectionId: string): Promise<string[]> => {
      logApiRequest("getCollectionGrants", {
        endpoint: `/principal/me/context-grants/collection?id=${collectionId}`,
        collectionId,
      });

      try {
        const response = await makeRequest(
          `/principal/me/context-grants/collection?id=${collectionId}`,
          {
            method: "GET",
          },
        );

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          logApiError("getCollectionGrants", errorData, { collectionId });
          return [];
        }

        const data: Record<string, unknown> | null = await response.json();
        const value =
          data && typeof data === "object" && !Array.isArray(data)
            ? data[collectionId]
            : undefined;
        const grants =
          Array.isArray(value) &&
          value.every((role) => typeof role === "string")
            ? value
            : [];
        logApiResponse("getCollectionGrants", {
          collectionId,
          grants,
        });
        return grants;
      } catch (error) {
        logApiError("getCollectionGrants", error, { collectionId });
        return [];
      }
    },
    [makeRequest],
  );

  const getUserDatasetGrants = useCallback(
    async (
      userId: string,
      datasetIds: string[],
    ): Promise<Record<string, string[]>> => {
      const params = datasetIds
        .map((id) => `id=${encodeURIComponent(id)}`)
        .join("&");
      const response = await makeRequest(
        `/principal/user/${userId}/context-grants/dataset?${params}`,
        { method: "GET" },
      );

      if (!response.ok) {
        throw await failedRequest("getUserDatasetGrants", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const getGroupDatasetGrants = useCallback(
    async (
      groupId: string,
      datasetIds: string[],
    ): Promise<Record<string, string[]>> => {
      const params = datasetIds
        .map((id) => `id=${encodeURIComponent(id)}`)
        .join("&");
      const response = await makeRequest(
        `/principal/group/${groupId}/context-grants/dataset?${params}`,
        { method: "GET" },
      );

      if (!response.ok) {
        throw await failedRequest("getGroupDatasetGrants", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const getUserCollectionGrants = useCallback(
    async (
      userId: string,
      collectionIds: string[],
    ): Promise<Record<string, string[]>> => {
      const params = collectionIds
        .map((id) => `id=${encodeURIComponent(id)}`)
        .join("&");
      const response = await makeRequest(
        `/principal/user/${userId}/context-grants/collection?${params}`,
        { method: "GET" },
      );

      if (!response.ok) {
        throw await failedRequest("getUserCollectionGrants", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const getGroupCollectionGrants = useCallback(
    async (
      groupId: string,
      collectionIds: string[],
    ): Promise<Record<string, string[]>> => {
      const params = collectionIds
        .map((id) => `id=${encodeURIComponent(id)}`)
        .join("&");
      const response = await makeRequest(
        `/principal/group/${groupId}/context-grants/collection?${params}`,
        { method: "GET" },
      );

      if (!response.ok) {
        throw await failedRequest("getGroupCollectionGrants", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const assignUserDatasetGrant = useCallback(
    async (userId: string, datasetId: string, role: string): Promise<void> => {
      const response = await makeRequest(
        `/principal/context-grants/user/${userId}/dataset/${datasetId}/role/${role}`,
        { method: "POST" },
      );

      if (!response.ok) {
        throw await failedRequest("assignUserDatasetGrant", response);
      }
    },
    [makeRequest],
  );

  const unassignUserDatasetGrant = useCallback(
    async (userId: string, datasetId: string, role: string): Promise<void> => {
      const response = await makeRequest(
        `/principal/context-grants/user/${userId}/dataset/${datasetId}/role/${role}`,
        { method: "DELETE" },
      );

      if (!response.ok) {
        throw await failedRequest("unassignUserDatasetGrant", response);
      }
    },
    [makeRequest],
  );

  const assignGroupDatasetGrant = useCallback(
    async (groupId: string, datasetId: string, role: string): Promise<void> => {
      const response = await makeRequest(
        `/principal/context-grants/group/${groupId}/dataset/${datasetId}/role/${role}`,
        { method: "POST" },
      );

      if (!response.ok) {
        throw await failedRequest("assignGroupDatasetGrant", response);
      }
    },
    [makeRequest],
  );

  const unassignGroupDatasetGrant = useCallback(
    async (groupId: string, datasetId: string, role: string): Promise<void> => {
      const response = await makeRequest(
        `/principal/context-grants/group/${groupId}/dataset/${datasetId}/role/${role}`,
        { method: "DELETE" },
      );

      if (!response.ok) {
        throw await failedRequest("unassignGroupDatasetGrant", response);
      }
    },
    [makeRequest],
  );

  const assignUserCollectionGrant = useCallback(
    async (
      userId: string,
      collectionId: string,
      role: string,
    ): Promise<void> => {
      const response = await makeRequest(
        `/principal/context-grants/user/${userId}/collection/${collectionId}/role/${role}`,
        { method: "POST" },
      );

      if (!response.ok) {
        throw await failedRequest("assignUserCollectionGrant", response);
      }
    },
    [makeRequest],
  );

  const unassignUserCollectionGrant = useCallback(
    async (
      userId: string,
      collectionId: string,
      role: string,
    ): Promise<void> => {
      const response = await makeRequest(
        `/principal/context-grants/user/${userId}/collection/${collectionId}/role/${role}`,
        { method: "DELETE" },
      );

      if (!response.ok) {
        throw await failedRequest("unassignUserCollectionGrant", response);
      }
    },
    [makeRequest],
  );

  const assignGroupCollectionGrant = useCallback(
    async (
      groupId: string,
      collectionId: string,
      role: string,
    ): Promise<void> => {
      const response = await makeRequest(
        `/principal/context-grants/group/${groupId}/collection/${collectionId}/role/${role}`,
        { method: "POST" },
      );

      if (!response.ok) {
        throw await failedRequest("assignGroupCollectionGrant", response);
      }
    },
    [makeRequest],
  );

  const unassignGroupCollectionGrant = useCallback(
    async (
      groupId: string,
      collectionId: string,
      role: string,
    ): Promise<void> => {
      const response = await makeRequest(
        `/principal/context-grants/group/${groupId}/collection/${collectionId}/role/${role}`,
        { method: "DELETE" },
      );

      if (!response.ok) {
        throw await failedRequest("unassignGroupCollectionGrant", response);
      }
    },
    [makeRequest],
  );

  const getCurrentUserContextGrants = useCallback(async (): Promise<
    ContextGrant[]
  > => {
    logApiRequest("getCurrentUserContextGrants", {
      endpoint: "/principal/me/context-grants",
    });

    const response = await makeRequest("/principal/me/context-grants", {
      method: "GET",
    });

    if (!response.ok) {
      throw await failedRequest("getCurrentUserContextGrants", response);
    }

    const data = await response.json();
    logApiResponse("getCurrentUserContextGrants", {
      count: Array.isArray(data) ? data.length : 0,
    });
    return Array.isArray(data) ? data : [];
  }, [makeRequest]);

  const getPrincipalPermissions = useCallback(async (): Promise<string[]> => {
    logApiRequest("getPrincipalPermissions", { endpoint: "/principal/me" });
    const response = await makeRequest("/principal/me?f=permissions", {
      method: "GET",
    });
    if (!response.ok) {
      throw await failedRequest("getPrincipalPermissions", response);
    }
    const data = await response.json();
    const permissions: unknown[] = Array.isArray(data?.permissions)
      ? data.permissions
      : [];
    logApiResponse("getPrincipalPermissions", { count: permissions.length });
    return permissions.filter((p): p is string => typeof p === "string");
  }, [makeRequest]);

  const grantCollectionPermission = useCallback(
    async (
      userId: string,
      collectionId: string,
      role: string,
    ): Promise<void> => {
      const response = await makeRequest(
        `/principal/context-grants/user/${userId}/collection/${collectionId}/role/${role}`,
        {
          method: "POST",
          headers: {
            "X-Request-Type": "grantPermission",
          },
        },
      );

      if (!response.ok) {
        throw await failedRequest("grantCollectionPermission", response);
      }
    },
    [makeRequest],
  );

  const deleteCollection = useCallback(
    async (collectionId: string): Promise<any> => {
      logApiRequest("deleteCollection", {
        endpoint: `/collection/${collectionId}`,
        collectionId,
      });

      const response = await makeRequest(`/collection/${collectionId}`, {
        method: "DELETE",
        headers: {
          "X-Request-Type": "deleteCollection",
        },
      });

      if (!response.ok) {
        throw await failedRequest("deleteCollection", response, {
          collectionId,
        });
      }

      logApiResponse("deleteCollection", { collectionId });
      return {};
    },
    [makeRequest],
  );

  const searchInDataExplore = useCallback(
    async (payload: any): Promise<any> => {
      const response = await makeRequest("/search/in-data-explore", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw await failedRequest("searchInDataExplore", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  /**
   * Home intent classification (UI #352). One classifier call through the
   * accepted `lib/intentRouting` adapter; it never creates a conversation.
   */
  const classifyIntent = useCallback(
    async (
      query: string,
      options: { signal?: AbortSignal } = {},
    ): Promise<ClassificationOutcome> => {
      if (!credentialsRef.current.token) return { ok: false, kind: "auth" };
      return classifyIntentRequest(makeRequest, query, options);
    },
    [makeRequest],
  );

  const searchCrossDataset = useCallback(
    async (payload: any): Promise<any> => {
      const response = await makeRequest("/search/cross-dataset", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw await failedRequest("searchCrossDataset", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const getConversation = useCallback(
    async (id: string, queryParams: string): Promise<any> => {
      const response = await makeRequest(
        `/conversation/${encodeURIComponent(id)}${queryParams}`,
        {
          method: "GET",
        },
      );

      if (!response.ok) {
        throw await failedRequest("getConversation", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const queryConversations = useCallback(
    async (payload: any): Promise<any> => {
      const response = await makeRequest("/conversation/me/query", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw await failedRequest("queryConversations", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const persistConversation = useCallback(
    async (payload: any, queryParams: string): Promise<any> => {
      const response = await makeRequest(
        `/conversation/me/persist${queryParams}`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        throw await failedRequest("persistConversation", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const persistConversationDeep = useCallback(
    async (payload: any, queryParams: string): Promise<any> => {
      const response = await makeRequest(
        `/conversation/me/persist/deep${queryParams}`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        throw await failedRequest("persistConversationDeep", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const queryMessages = useCallback(
    async (payload: any): Promise<any> => {
      const response = await makeRequest("/conversation/message/me/query", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw await failedRequest("queryMessages", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const updateConversation = useCallback(
    async (
      id: string,
      payload: { name: string; eTag: string },
    ): Promise<any> => {
      const response = await makeRequest(
        `/conversation/me/persist?f=id&f=etag&f=name`,
        {
          method: "POST",
          body: JSON.stringify({
            id: id,
            name: payload.name,
            eTag: payload.eTag,
          }),
        },
      );

      if (!response.ok) {
        throw await failedRequest("updateConversation", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const deleteConversation = useCallback(
    async (id: string): Promise<any> => {
      const response = await makeRequest(
        `/conversation/${encodeURIComponent(id)}`,
        {
          method: "DELETE",
        },
      );

      if (!response.ok) {
        throw await failedRequest("deleteConversation", response);
      }

      return {};
    },
    [makeRequest],
  );

  const getConversationDatasetLinks = useCallback(
    async (id: string): Promise<ConversationDatasetLinks> => {
      const response = await makeRequest(
        `/conversation/${encodeURIComponent(id)}?f=eTag&f=datasets.id&f=datasets.eTag&f=datasets.dataset.id`,
        { method: "GET" },
      );

      if (!response.ok) {
        throw await failedRequest("getConversationDatasetLinks", response);
      }

      const body = (await response.json()) as {
        eTag?: unknown;
        datasets?: unknown;
      };
      if (typeof body.eTag !== "string" || body.eTag === "") {
        throw new Error("The conversation came back without an ETag.");
      }
      const links: ConversationDatasetLink[] = [];
      for (const item of Array.isArray(body.datasets) ? body.datasets : []) {
        const link = item as {
          id?: unknown;
          eTag?: unknown;
          dataset?: { id?: unknown } | null;
        } | null;
        const datasetId = link?.dataset?.id;
        if (
          typeof link?.id === "string" &&
          typeof link.eTag === "string" &&
          typeof datasetId === "string"
        ) {
          links.push({ id: link.id, eTag: link.eTag, datasetId });
        }
      }
      return { eTag: body.eTag, links };
    },
    [makeRequest],
  );

  const patchConversationDatasets = useCallback(
    async (
      id: string,
      items: readonly ConversationDatasetPatchItem[],
      eTag: string,
    ): Promise<void> => {
      const response = await makeRequest(
        "/conversation/me/patch/dataset?f=id&f=eTag",
        {
          method: "POST",
          body: JSON.stringify({ id, conversationDatasets: items, eTag }),
        },
      );

      if (!response.ok) {
        throw await failedRequest("patchConversationDatasets", response);
      }
    },
    [makeRequest],
  );

  const getFieldsOfScience = useCallback(
    async (options?: VocabularyReadOptions): Promise<any> => {
      const response = await makeRequest(
        "/vocabulary/fields-of-science",
        { method: "GET", signal: options?.signal },
        options,
      );

      if (!response.ok) {
        throw await failedRequest("getFieldsOfScience", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const getLicenses = useCallback(
    async (options?: VocabularyReadOptions): Promise<any> => {
      const response = await makeRequest(
        "/vocabulary/license",
        { method: "GET", signal: options?.signal },
        options,
      );

      if (!response.ok) {
        throw await failedRequest("getLicenses", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const queryUsers = useCallback(
    async (payload: UserLookup): Promise<UserQueryResult> => {
      // A count, not the ids: user ids identify people.
      logApiRequest("queryUsers", {
        endpoint: "/user/query",
        idCount: payload.ids?.length ?? 0,
      });

      const response = await makeRequest("/user/query", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw await failedRequest("queryUsers", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const queryUserGroups = useCallback(
    async (payload: UserGroupLookup): Promise<UserGroupQueryResult> => {
      const endpoint = publicEnv("USER_GROUPS_ENDPOINT", "/user/group/query");
      logApiRequest("queryUserGroups", {
        endpoint,
        idCount: payload.ids?.length ?? 0,
      });

      const response = await makeRequest(endpoint, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw await failedRequest("queryUserGroups", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const buildFieldsQuery = (fields?: string[]) => {
    if (!fields || fields.length === 0) return "";
    return `?${fields.map((f) => `f=${encodeURIComponent(f)}`).join("&")}`;
  };

  const getUserSettingsByKey = useCallback(
    async (
      settingsKey: string,
      fields: string[] = [
        "id",
        "key",
        "value",
        "eTag",
        "createdAt",
        "updatedAt",
      ],
    ): Promise<UserSettings[]> => {
      const qs = buildFieldsQuery(fields);

      const response = await makeRequest(
        `/user/settings/key/${settingsKey}${qs}`,
        {
          method: "GET",
        },
      );

      if (!response.ok) {
        throw await failedRequest("getUserSettingsByKey", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const getDatasetById = useCallback(
    async (
      id: string,
      fields?: string[],
      /**
       * Optional, additive. With `principalId`, a 401 is refreshed and retried
       * only for that principal (as `downloadDatasetFile` does), and `signal`
       * stops the read, including between the refresh and the retry. Without
       * it the transport's default 401 handling applies.
       */
      read?: { signal?: AbortSignal; principalId?: string },
    ): Promise<any> => {
      const qs = buildFieldsQuery(fields);
      logApiRequest("getDatasetById", { endpoint: `/dataset/${id}` });

      const response = await makeRequest(
        `/dataset/${encodeURIComponent(id)}${qs}`,
        {
          method: "GET",
          headers: { "X-Request-Type": "getDatasetById" },
          signal: read?.signal,
        },
        read?.principalId === undefined
          ? undefined
          : { expectedPrincipalId: read.principalId },
      );

      if (!response.ok) {
        throw reportGatewayError(
          "getDatasetById",
          await readGatewayError(response),
          { id },
        );
      }

      const result = await response.json();
      logApiResponse("getDatasetById", { id });
      return result;
    },
    [makeRequest],
  );

  const downloadDatasetFile = useCallback(
    async (
      datasetId: string,
      fileObjectNodeId: string,
      signal?: AbortSignal,
    ): Promise<Response> => {
      logApiRequest("downloadDatasetFile", { datasetId, fileObjectNodeId });

      const response = await makeRequest(
        `/storage/download/dataset/${encodeURIComponent(datasetId)}/file-object/${encodeURIComponent(fileObjectNodeId)}`,
        {
          method: "GET",
          headers: { "X-Request-Type": "downloadDatasetFile" },
          signal,
        },
        principalId === null
          ? { retryOn401: false }
          : { expectedPrincipalId: principalId },
      );

      if (!response.ok) {
        throw reportGatewayError(
          "downloadDatasetFile",
          await readGatewayError(response),
          { datasetId, fileObjectNodeId },
        );
      }

      logApiResponse("downloadDatasetFile", { datasetId, fileObjectNodeId });
      return response;
    },
    [makeRequest, principalId],
  );

  const getDatasetRecommendations = useCallback(
    async (
      datasetId: string,
      { signal }: { signal?: AbortSignal } = {},
    ): Promise<DatasetRecommendationsResult> => {
      if (!credentialsRef.current.token) return { status: "failed" };

      // Everything below answers with a result: building the URL can throw
      // too (a URIError on a malformed id).
      try {
        const endpoint = `/search/dataset/${encodeURIComponent(
          datasetId,
        )}/recommend?${RECOMMENDATION_QUERY}`;

        logApiRequest("getDatasetRecommendations", {
          datasetId,
          n: RECOMMENDATION_COUNT,
        });

        // No refresh and no sign-out on 401: the recommend endpoint answers
        // 401 "insufficient rights" for datasets the user can't access, and
        // the section explains that refusal instead (as it does a 403).
        const response = await makeRequest(
          endpoint,
          {
            method: "GET",
            headers: { "X-Request-Type": "getDatasetRecommendations" },
            signal,
          },
          { retryOn401: false },
        );

        if (!response.ok) {
          const error = reportGatewayError(
            "getDatasetRecommendations",
            await readGatewayError(response),
            { datasetId },
          );
          const result = recommendationsFromStatus(response.status);
          return result.status === "failed"
            ? { ...result, failure: error }
            : result;
        }

        const result = recommendationsFromBody(await response.json());
        logApiResponse("getDatasetRecommendations", {
          datasetId,
          count: result.status === "datasets" ? result.datasets.length : 0,
        });
        return result;
      } catch (error) {
        // A cancelled read is the caller leaving, not a failure.
        if (!signal?.aborted) {
          logApiError("getDatasetRecommendations", error, { datasetId });
        }
        return { status: "failed" };
      }
    },
    [makeRequest],
  );

  /**
   * Which DataGEMS services know the dataset (`features`), or null when that
   * cannot be read (no session, refused, failed, no `features` in the answer).
   * Asked on its own request: the Gateway asks the recommender for it, and a
   * recommender error fails the whole request.
   */
  const getDatasetFeatures = useCallback(
    async (
      datasetId: string,
      { signal }: { signal?: AbortSignal } = {},
    ): Promise<DatasetFeatures | FeaturesUnread> => {
      if (!credentialsRef.current.token) return featuresUnread();
      try {
        const endpoint = `/dataset/${encodeURIComponent(
          datasetId,
        )}?f=id&f=features`;
        logApiRequest("getDatasetFeatures", { datasetId });
        // A 401 here only means the status is unknown: no refresh, no sign-out.
        const response = await makeRequest(
          endpoint,
          {
            method: "GET",
            headers: { "X-Request-Type": "getDatasetFeatures" },
            signal,
          },
          { retryOn401: false },
        );
        if (!response.ok) {
          const error = reportGatewayError(
            "getDatasetFeatures",
            await readGatewayError(response),
            { datasetId },
          );
          return featuresUnread(error);
        }
        const features = featuresFromBody(await response.json());
        logApiResponse("getDatasetFeatures", { datasetId, features });
        return features ?? featuresUnread();
      } catch (error) {
        if (!signal?.aborted) {
          logApiError("getDatasetFeatures", error, { datasetId });
        }
        return featuresUnread();
      }
    },
    [makeRequest],
  );

  const getUserFavorites = useCallback(
    async (
      fields: string[] = [
        "id",
        "dataset.id",
        "dataset.name",
        "dataset.description",
        "dataset.keywords",
        "dataset.fieldOfScience",
        "dataset.datePublished",
        "dataset.license",
        "dataset.url",
        "dataset.permissions.searchDataset",
        "dataset.collections.id",
        "dataset.collections.name",
        "dataset.collections.code",
      ],
    ): Promise<UserFavorite[]> => {
      const qs = buildFieldsQuery(fields);
      logApiRequest("getUserFavorites", {
        endpoint: "/user/settings/favorites/dataset",
      });

      const response = await makeRequest(
        `/user/settings/favorites/dataset${qs}`,
        {
          method: "GET",
          headers: { "X-Request-Type": "getUserFavorites" },
        },
      );

      if (!response.ok) {
        throw await failedRequest("getUserFavorites", response);
      }

      const result = await response.json();
      logApiResponse("getUserFavorites", {
        count: Array.isArray(result) ? result.length : 0,
      });
      return Array.isArray(result) ? result : [];
    },
    [makeRequest],
  );

  const addFavoriteDataset = useCallback(
    async (datasetId: string): Promise<UserFavorite> => {
      logApiRequest("addFavoriteDataset", {
        endpoint: "/user/settings/favorites/dataset/persist",
        datasetId,
      });

      const response = await makeRequest(
        "/user/settings/favorites/dataset/persist?f=id&f=dataset.id",
        {
          method: "POST",
          body: JSON.stringify({ datasetId }),
          headers: { "X-Request-Type": "addFavoriteDataset" },
        },
      );

      if (!response.ok) {
        throw await failedRequest("addFavoriteDataset", response, {
          datasetId,
        });
      }

      const result = await response.json();
      logApiResponse("addFavoriteDataset", { datasetId });
      return result;
    },
    [makeRequest],
  );

  const removeFavoriteDataset = useCallback(
    async (datasetId: string): Promise<void> => {
      logApiRequest("removeFavoriteDataset", {
        endpoint: `/user/settings/favorites/dataset/${datasetId}`,
        datasetId,
      });

      const response = await makeRequest(
        `/user/settings/favorites/dataset/${encodeURIComponent(datasetId)}`,
        {
          method: "DELETE",
          headers: { "X-Request-Type": "removeFavoriteDataset" },
        },
      );

      if (!response.ok) {
        throw await failedRequest("removeFavoriteDataset", response, {
          datasetId,
        });
      }

      logApiResponse("removeFavoriteDataset", { datasetId });
    },
    [makeRequest],
  );

  const getUserSettingsById = useCallback(
    async (
      id: string,
      fields: string[] = [
        "id",
        "key",
        "value",
        "eTag",
        "createdAt",
        "updatedAt",
      ],
    ): Promise<UserSettings> => {
      const qs = buildFieldsQuery(fields);

      const response = await makeRequest(`/user/settings/id/${id}${qs}`, {
        method: "GET",
      });

      if (!response.ok) {
        throw await failedRequest("getUserSettingsById", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const deleteUserSettingsById = useCallback(
    async (id: string): Promise<void> => {
      const response = await makeRequest(`/user/settings/id/${id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw await failedRequest("deleteUserSettingsById", response);
      }
    },
    [makeRequest],
  );

  const deleteUserSettingsByKey = useCallback(
    async (key: string): Promise<void> => {
      const response = await makeRequest(`/user/settings/key/${key}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw await failedRequest("deleteUserSettingsByKey", response);
      }
    },
    [makeRequest],
  );

  const getUserSettings = getUserSettingsByKey;

  const saveUserSettings = useCallback(
    async (
      payload: UserSettingsPersist & { value: unknown },
      id?: string,
    ): Promise<UserSettings> => {
      const body: UserSettingsPersist & { value: string } = {
        ...payload,
        value: JSON.stringify(payload.value),
      };
      if (id) {
        body.id = id;
      }

      const response = await makeRequest(`/user/settings/persist`, {
        method: "POST",
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        throw await failedRequest("saveUserSettings", response);
      }

      return response.json();
    },
    [makeRequest],
  );

  const getRecommendNextQueries = useCallback(
    async (
      query: string,
      { signal }: { signal?: AbortSignal } = {},
    ): Promise<{
      result?: Array<{ query?: string | null }> | null;
      next_queries?: string[];
    }> => {
      logApiRequest("getRecommendNextQueries", {
        endpoint: "/search/recommend",
      });

      const response = await makeRequest(
        "/search/recommend",
        {
          method: "POST",
          body: JSON.stringify({ query, project: { fields: ["query"] } }),
          signal,
        },
        undefined,
        warnQueryRecommendationsUnavailable,
      );

      if (!response.ok) {
        throw warnQueryRecommendationsUnavailable(
          "getRecommendNextQueries",
          await readGatewayError(response),
        );
      }

      const result = await response.json();
      logApiResponse("getRecommendNextQueries", {
        queriesCount: result.result?.length || result.next_queries?.length || 0,
      });
      return result;
    },
    [makeRequest],
  );

  const getUploadAllowedExtensions = useCallback(async (): Promise<
    string[]
  > => {
    logApiRequest("getUploadAllowedExtensions", {
      endpoint: "/storage/upload/allowed-extension",
    });
    const response = await makeRequest("/storage/upload/allowed-extension", {
      method: "GET",
    });
    if (!response.ok) {
      throw await failedRequest("getUploadAllowedExtensions", response);
    }
    const result = await response.json();
    logApiResponse("getUploadAllowedExtensions", {
      count: Array.isArray(result) ? result.length : 0,
    });
    return Array.isArray(result) ? result : [];
  }, [makeRequest]);

  const uploadDatasetFiles = useCallback(
    async (
      files: File[],
      onProgress?: (loaded: number, total: number) => void,
    ): Promise<string[]> => {
      if (!files.length) return [];
      const { token, principalId: currentPrincipalId } = credentialsRef.current;
      if (!hasToken || !token || principalId !== currentPrincipalId) {
        throw new Error(ApiErrorMessage.NO_AUTH_TOKEN);
      }
      const url = gatewayRequestUrl(baseUrl, "/storage/upload/dataset");
      logApiRequest("uploadDatasetFiles", {
        endpoint: "/storage/upload/dataset",
        fileCount: files.length,
      });

      const formData = new FormData();
      files.forEach((file, index) => {
        formData.append(`file${index + 1}`, file);
      });

      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();

        xhr.upload.addEventListener("progress", (event) => {
          if (event.lengthComputable && onProgress) {
            onProgress(event.loaded, event.total);
          }
        });

        xhr.addEventListener("load", () => {
          if (xhr.status === 401 && typeof window !== "undefined") {
            if (window.location.pathname !== getLogoutUrl()) {
              window.location.href = getLogoutUrl();
            }
            reject(new Error(ApiErrorMessage.NO_AUTH_TOKEN));
            return;
          }
          if (xhr.status < 200 || xhr.status >= 300) {
            let errorData: unknown;
            try {
              errorData = JSON.parse(xhr.responseText);
            } catch {
              /* not JSON: classified as generic */
            }
            reject(
              reportGatewayError(
                "uploadDatasetFiles",
                gatewayErrorFromResponse(xhr.status, errorData),
              ),
            );
            return;
          }
          try {
            const result = JSON.parse(xhr.responseText);
            const rawPaths = Array.isArray(result) ? result : [];
            const paths = rawPaths.map((item: unknown) => {
              if (typeof item === "string") return item;
              if (typeof item === "object" && item !== null) {
                const obj = item as Record<string, unknown>;
                const loc =
                  obj.Location ?? obj.location ?? obj.path ?? obj.Path;
                return typeof loc === "string" ? loc : "";
              }
              return "";
            });
            logApiResponse("uploadDatasetFiles", {
              pathCount: paths.length,
            });
            resolve(paths);
          } catch {
            reject(new Error(ApiErrorMessage.UPLOAD_DATASET_FAILED));
          }
        });

        xhr.addEventListener("error", (event) => {
          reject(
            reportGatewayError(
              "uploadDatasetFiles",
              gatewayErrorFromNetworkFailure(event),
            ),
          );
        });

        xhr.addEventListener("abort", () => {
          reject(new Error(ApiErrorMessage.UPLOAD_DATASET_FAILED));
        });

        xhr.open("POST", url);
        xhr.setRequestHeader("Authorization", `Bearer ${token}`);
        xhr.setRequestHeader("oauth2", token);
        xhr.setRequestHeader(
          "Cache-Control",
          "no-cache, no-store, must-revalidate",
        );
        xhr.send(formData);
      });
    },
    [hasToken, baseUrl, principalId],
  );

  const onboardDataset = useCallback(
    async (payload: {
      code: string;
      name: string;
      description: string;
      license: string;
      mimeType: string;
      size: number;
      url?: string;
      version?: string;
      headline: string;
      keywords: string[];
      fieldOfScience: string[];
      language?: string[];
      country?: string[];
      datePublished: string;
      citeAs?: string;
      conformsTo?: string;
      dataLocations: Array<{ kind: number; location: string }>;
    }): Promise<string> => {
      // Send exact path from upload – backend resolves it internally.
      const dataLocationsMapped = payload.dataLocations.map((d) => ({
        Kind: d.kind,
        Location: (d.location ?? "").trim(),
      }));

      const buildOnboardPayload = (
        dataLocations: Array<{ Kind: number; Location: string }>,
      ) => ({
        code: payload.code,
        name: payload.name,
        Description: payload.description,
        License: payload.license,
        MimeType: payload.mimeType,
        Size: payload.size,
        Url: payload.url ?? "",
        Version: payload.version ?? "",
        Headline: payload.headline,
        Keywords: payload.keywords,
        FieldOfScience: payload.fieldOfScience,
        Language: payload.language ?? [],
        Country: payload.country ?? [],
        DatePublished: payload.datePublished,
        CiteAs: payload.citeAs ?? "",
        ConformsTo: payload.conformsTo ?? "",
        DataLocations: dataLocations,
      });

      const apiPayload = buildOnboardPayload(dataLocationsMapped);

      logApiRequest("onboardDataset", {
        endpoint: "/dataset/onboard",
        locationCount: dataLocationsMapped.length,
      });

      const response = await makeRequest("/dataset/onboard", {
        method: "POST",
        body: JSON.stringify(apiPayload),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));

        if (namesDataLocations(errorData)) {
          const candidates = [
            dataLocationsMapped.map((d) => ({
              ...d,
              Location: d.Location.replace(
                "/s3/gw-service/",
                "/storage/datagems/gw/",
              ),
            })),
          ];

          for (const candidate of candidates) {
            const sameAsOriginal = candidate.every(
              (value, idx) =>
                value.Location === dataLocationsMapped[idx]?.Location,
            );
            if (sameAsOriginal) continue;

            const retryResponse = await makeRequest("/dataset/onboard", {
              method: "POST",
              body: JSON.stringify(buildOnboardPayload(candidate)),
            });
            if (retryResponse.ok) {
              const retryResult = await retryResponse.json();
              const retryDatasetId =
                typeof retryResult === "string"
                  ? retryResult
                  : (retryResult?.id ?? "");
              logApiResponse("onboardDataset", {
                datasetId: retryDatasetId,
                recoveredWithLocationFallback: true,
              });
              return retryDatasetId;
            }
          }
        }

        // The body was already read for the location retry above.
        throw reportGatewayError(
          "onboardDataset",
          gatewayErrorFromResponse(response.status, errorData),
        );
      }

      const result = await response.json();
      const datasetId =
        typeof result === "string" ? result : (result?.id ?? "");
      logApiResponse("onboardDataset", { datasetId });
      return datasetId;
    },
    [makeRequest],
  );

  const getLinguisticFeatures = useCallback(
    async (payload: { DatasetIds: string[]; Query: string }): Promise<any> => {
      logApiRequest("getLinguisticFeatures", {
        endpoint: "/pilot/language/linguistic-features",
        datasetIds: payload.DatasetIds,
      });
      const response = await makeRequest(
        "/pilot/language/linguistic-features",
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        throw await failedRequest("getLinguisticFeatures", response);
      }
      const result = await response.json();
      // The answer and its terms can repeat the typed question.
      logApiResponse("getLinguisticFeatures", {
        conversationId: result?.conversationId,
        hasResult: Boolean(result?.result),
      });
      return result;
    },
    [makeRequest],
  );

  const profileDataset = useCallback(
    async (datasetId: string, dataStoreKind: number): Promise<string> => {
      logApiRequest("profileDataset", {
        endpoint: "/dataset/profile",
        datasetId,
      });
      const response = await makeRequest("/dataset/profile", {
        method: "POST",
        body: JSON.stringify({ id: datasetId, dataStoreKind }),
      });
      if (!response.ok) {
        throw await failedRequest("profileDataset", response);
      }
      const result = await response.json();
      const id =
        typeof result === "string" ? result : (result?.id ?? datasetId);
      logApiResponse("profileDataset", { datasetId: id });
      return id;
    },
    [makeRequest],
  );

  return {
    hasToken,
    token,
    authAvailability,
    profileApi,
    sessionPrincipalId: authAvailability === "available" ? principalId : null,
    datasetOnboarding,
    datasetPermissions,
    powerSearchGateway,
    classifyIntent,
    queryDatasets,
    datasetMetadata,
    queryCollections,
    queryUserCollections,
    createUserCollection,
    renameCollection,
    addDatasetToUserCollection,
    removeDatasetFromUserCollection,
    getDatasetById,
    downloadDatasetFile,
    getDatasetRecommendations,
    getDatasetFeatures,
    getUserFavorites,
    addFavoriteDataset,
    removeFavoriteDataset,
    getCollectionGrants,
    grantCollectionPermission,
    deleteCollection,
    getCurrentUserContextGrants,
    getPrincipalPermissions,
    getUserDatasetGrants,
    getGroupDatasetGrants,
    getUserCollectionGrants,
    getGroupCollectionGrants,
    assignUserDatasetGrant,
    unassignUserDatasetGrant,
    assignGroupDatasetGrant,
    unassignGroupDatasetGrant,
    assignUserCollectionGrant,
    unassignUserCollectionGrant,
    assignGroupCollectionGrant,
    unassignGroupCollectionGrant,
    searchInDataExplore,
    searchCrossDataset,
    getConversation,
    queryConversations,
    persistConversation,
    persistConversationDeep,
    queryMessages,
    updateConversation,
    deleteConversation,
    getConversationDatasetLinks,
    patchConversationDatasets,
    getFieldsOfScience,
    getLicenses,
    queryUsers,
    queryUserGroups,
    getUserSettings,
    getUserSettingsByKey,
    getUserSettingsById,
    deleteUserSettingsById,
    deleteUserSettingsByKey,
    saveUserSettings,
    getRecommendNextQueries,
    getUploadAllowedExtensions,
    uploadDatasetFiles,
    onboardDataset,
    profileDataset,
    getLinguisticFeatures,
  };
}
