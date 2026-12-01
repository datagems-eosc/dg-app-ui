"use client";

import { useEffect, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";
import type { DatasetRecommendationsResult } from "@/lib/datasetRecommendations";

/** What one round of requests ends with. */
type Answer = {
  datasetId: string;
  result: DatasetRecommendationsResult;
  // Set when an expired session token may have caused the result.
  retryOnNewToken: boolean;
  // The token the deciding request was sent with.
  token: string | undefined;
};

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
 * no-access answer, or a feature status that could not be read, each newer
 * token gets one try.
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
  // Kept with the dataset it answers, so an answer never shows on another
  // dataset's page. The adapters stay stable across token refreshes, so the
  // answer keeps the token that actually sent the deciding request.
  const [answer, setAnswer] = useState<Answer | null>(null);

  const current = answer?.datasetId === datasetId ? answer : null;
  // An answer that an expired token may have caused is final only when the
  // token in use now got it.
  const needsRequest =
    current === null || (current.retryOnNewToken && current.token !== token);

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
    const ask = async (): Promise<Answer | null> => {
      const featuresToken = requestRef.current.token;
      const features = await readFeatures(datasetId, { signal }).catch(
        () => null,
      );
      if (signal.aborted) return null;
      // Ask only on a confirmed `true`; retry only a status that could not be
      // read.
      if (features?.recommendation !== true) {
        return {
          datasetId,
          result: {
            status: features?.recommendation === false ? "notKnown" : "failed",
          },
          retryOnNewToken: features === null,
          token: featuresToken,
        };
      }
      const { token: sendToken } = requestRef.current;
      const result = await send(datasetId, { signal }).catch(
        () => ({ status: "failed" }) as const,
      );
      return {
        datasetId,
        result,
        retryOnNewToken: result.status === "noAccess",
        token: sendToken,
      };
    };
    ask().then((outcome) => {
      settled = true;
      if (outcome && !signal.aborted) {
        setAnswer(outcome);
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
