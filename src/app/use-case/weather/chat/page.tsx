"use client";

import { Suspense } from "react";
import { ChatPageContent } from "@/app/chat/ChatPageContent";
import { useFeatureFlags } from "@/contexts/FeatureFlagsContext";
import { useCollectionByName } from "../../useCollectionByName";

function WeatherChatInner() {
  const { collectionId } = useCollectionByName("Meteo");
  const { flags, datasetIds } = useFeatureFlags();

  const pinnedDatasetId =
    flags.pinnedDatasetWeather && datasetIds.pinnedDatasetWeather
      ? datasetIds.pinnedDatasetWeather
      : null;

  return (
    <ChatPageContent
      withLayout={false}
      forcedCollectionId={pinnedDatasetId ? null : collectionId}
      forcedDatasetIds={pinnedDatasetId ? [pinnedDatasetId] : undefined}
      showConversationName={false}
      hideCollectionActions={true}
    />
  );
}

export default function WeatherChatPage() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <WeatherChatInner />
    </Suspense>
  );
}
