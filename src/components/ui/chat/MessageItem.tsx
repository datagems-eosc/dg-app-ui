"use client";

import type { Message } from "@/types/chat";
import { AIMessage } from "./AIMessage";
import { UserMessage } from "./UserMessage";

interface MessageItemProps {
  message: Message;
  questionDatasetIds?: string[];
  onSourcesClick?: (messageId: string) => void;
  onRecommendationClick?: (recommendation: string) => void;
  onDatasetProposalConfirm?: (messageId: string) => void;
  isLastAIMessage?: boolean;
}

export default function MessageItem({
  message,
  questionDatasetIds,
  onSourcesClick,
  onRecommendationClick,
  onDatasetProposalConfirm,
  isLastAIMessage = false,
}: MessageItemProps) {
  return (
    <div className="space-y-4">
      {message.type === "user" ? (
        <UserMessage content={message.content} />
      ) : (
        <AIMessage
          message={message}
          questionDatasetIds={questionDatasetIds}
          onSourcesClick={() => onSourcesClick?.(message.id)}
          onRecommendationClick={onRecommendationClick}
          onDatasetProposalConfirm={() =>
            onDatasetProposalConfirm?.(message.id)
          }
          isLastAIMessage={isLastAIMessage}
        />
      )}
    </div>
  );
}
