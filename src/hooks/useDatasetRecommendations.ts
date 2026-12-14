"use client";

import { useEffect, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";
import { featuresUnread } from "@/lib/datasetFeatures";
import type { DatasetRecommendationsResult } from "@/lib/datasetRecommendations";

type Answer = {
  datasetId: string;
  result: DatasetRecommendationsResult;
  retryOnNewToken: boolean;
  token: string | undefined;
};

/**
 * The recommendations for a dataset, or null while they load (including
 * while the session has no token yet).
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
  const [answer, setAnswer] = useState<Answer | null>(null);

  const current = answer?.datasetId === datasetId ? answer : null;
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
      const features = await readFeatures(datasetId, { signal }).catch(() =>
        featuresUnread(),
      );
      if (signal.aborted) return null;
      if ("unread" in features) {
        return {
          datasetId,
          result: features.reference
            ? { status: "failed", reference: features.reference }
            : { status: "failed" },
          retryOnNewToken: true,
          token: featuresToken,
        };
      }
      if (features.recommendation !== true) {
        return {
          datasetId,
          result: {
            status: features.recommendation === false ? "notKnown" : "failed",
          },
          retryOnNewToken: false,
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
