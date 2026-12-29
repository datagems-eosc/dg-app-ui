"use client";

import { AIMessageActions } from "@ui/chat/AIMessageActions";
import { AIMessageContent } from "@ui/chat/AIMessageContent";
import { AIMessageHeader } from "@ui/chat/AIMessageHeader";
import { AnswerParts } from "@ui/chat/answer/AnswerParts";
import { ChatRecommendations } from "@ui/chat/ChatRecommendations";
import DatasetProposalBlock from "@ui/chat/DatasetProposalBlock";
import { TemperatureMap } from "@ui/chat/TemperatureMap";
import { ErrorMessage } from "@ui/ErrorMessage";
import { useFeatureFlag } from "@/contexts/FeatureFlagsContext";
import { resolveQueryLocation } from "@/lib/answerData/queryLocation";
import type { Message } from "@/types/chat";

interface AIMessageProps {
  message: Message;
  onSourcesClick?: () => void;
  onRecommendationClick?: (recommendation: string) => void;
  onDatasetProposalConfirm?: () => void;
  onDatasetProposalToggle?: (id: string, title: string) => void;
  selectedDatasetIds?: string[];
  isRequestPending?: boolean;
  isLastAIMessage?: boolean;
  isLatestProposal?: boolean;
}

export function AIMessage({
  message,
  onSourcesClick,
  onRecommendationClick,
  onDatasetProposalConfirm,
  onDatasetProposalToggle,
  selectedDatasetIds,
  isRequestPending = false,
  isLastAIMessage = false,
  isLatestProposal = true,
}: AIMessageProps) {
  const questionRecommendationEnabled = useFeatureFlag(
    "questionRecommendation",
  );
  const datasetRecommendationEnabled = useFeatureFlag("datasetRecommendation");
  const shouldShowRecommendations =
    questionRecommendationEnabled &&
    isLastAIMessage &&
    (message.recommendationsLoading ||
      (message.recommendations && message.recommendations.length > 0));
  const failure = message.parts ? undefined : message.error;
  const tableParts =
    message.parts?.filter((part) => part.type === "table") ?? [];
  const hasQueryLocation = tableParts.some(
    (part) => resolveQueryLocation(part) !== null,
  );

  return (
    <div className="w-full max-w-full space-y-4 shadow-s1 border border-slate-350 rounded-2xl p-4 sm:px-6 sm:py-5">
      <AIMessageHeader />

      {datasetRecommendationEnabled &&
      message.datasetProposal &&
      message.datasetProposal.length > 0 ? (
        <DatasetProposalBlock
          datasets={message.datasetProposal}
          selectedDatasetIds={selectedDatasetIds}
          onConfirm={onDatasetProposalConfirm ?? (() => {})}
          onToggleDataset={onDatasetProposalToggle}
          showAction={isLatestProposal}
          isSubmitting={message.datasetProposalSubmitting || isRequestPending}
          isResolved={message.datasetProposalResolved}
        />
      ) : (
        <>
          {hasQueryLocation ? null : (
            <TemperatureMap
              content={message.content}
              latitude={message.latitude}
              longitude={message.longitude}
              tableData={tableParts[0]?.table}
              baseRadius={90}
              heatOpacity={0.55}
              requireTableData={false}
            />
          )}
          {failure && (
            <p className="break-words text-body-16-regular text-gray-750">
              <ErrorMessage error={failure} />
            </p>
          )}
          {!failure && message.content.trim() !== "" && (
            <AIMessageContent content={message.content} />
          )}
          {message.parts && (
            <AnswerParts
              parts={message.parts}
              hasMissingPart={message.hasMissingPart}
              error={message.error}
            />
          )}
          <AIMessageActions
            sources={message.sources}
            onSourcesClick={onSourcesClick}
          />
        </>
      )}

      {shouldShowRecommendations && (
        <ChatRecommendations
          recommendations={message.recommendations}
          onRecommendationClick={onRecommendationClick ?? (() => {})}
          isLoading={message.recommendationsLoading}
        />
      )}
    </div>
  );
}
