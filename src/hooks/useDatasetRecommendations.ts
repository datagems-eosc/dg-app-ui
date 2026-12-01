"use client";

import { useEffect, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";
import type { DatasetRecommendationsResult } from "@/lib/datasetRecommendations";

/**
 * The recommendations for a dataset, or null while they load (including
 * while the session has no token yet).
 *
 * The dataset's feature status is read first, and the recommender is asked
 * only when it says the recommender knows the dataset. A status that says it
 * does not ends as not known; one that has no recommendation flag or cannot be
 * read (refused, failed) ends as failed. Neither sends a recommend request.
 *
 * A refreshed session token is no reason to ask again, with one exception: an
 * expired token is refused like a dataset the user cannot open, so after a
 * no-access answer each newer token gets one try.
 */
export function useDatasetRecommendations(
  datasetId: string,
): DatasetRecommendationsResult | null {
  const { getDatasetRecommendations, getDatasetFeatures, hasToken, token } =
    useApi();
  const requestRef = useRef({
    getDatasetRecommendations,
    getDatasetFeatures,
    token,
  });
  useEffect(() => {
    requestRef.current = {
      getDatasetRecommendations,
      getDatasetFeatures,
      token,
    };
  });
  // Keep the credential that actually sent the request. The callback now stays
  // stable across refreshes, including when a refusal arrives after a refresh.
  const [answer, setAnswer] = useState<{
    datasetId: string;
    result: DatasetRecommendationsResult;
    token: string | undefined;
  } | null>(null);

  const current = answer?.datasetId === datasetId ? answer : null;
  const needsRequest =
    current === null ||
    (current.result.status === "noAccess" && current.token !== token);

  // `current` is a dependency so that every new answer is checked again.
  useEffect(() => {
    if (!datasetId || !hasToken || !needsRequest) return;
    const {
      getDatasetRecommendations: send,
      getDatasetFeatures: readFeatures,
    } = requestRef.current;
    // Leaving the page or the dataset cancels the requests still running: the
    // first recommend answer can take about 40 seconds.
    // Only while they run: an answered request aborted afterwards still shows
    // as cancelled in the browser's network panel.
    const controller = new AbortController();
    const { signal } = controller;
    let settled = false;
    // Backstop only: the adapters never reject. If one did, the section must
    // not stay loading.
    const ask = async (): Promise<typeof answer> => {
      const features = await readFeatures(datasetId, { signal }).catch(
        () => null,
      );
      if (signal.aborted) return null;
      const { token } = requestRef.current;
      // Ask only on a confirmed `true`.
      if (features?.recommendation !== true) {
        const status =
          features?.recommendation === false ? "notKnown" : "failed";
        return { datasetId, result: { status }, token };
      }
      const result = await send(datasetId, { signal }).catch(
        () => ({ status: "failed" }) as const,
      );
      return { datasetId, result, token };
    };
    ask().then((result) => {
      settled = true;
      if (result && !signal.aborted) {
        setAnswer(result);
      }
    });
    return () => {
      if (!settled) controller.abort();
    };
  }, [datasetId, hasToken, needsRequest, current]);

  // A refusal stays up while a newer token is tried: the token rotates every
  // few minutes, and a refused page must not flash loading each time.
  return current?.result ?? null;
}
