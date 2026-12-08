"use client";

import type { Message } from "@/types/chat";
import { AIMessage } from "./AIMessage";
import { UserMessage } from "./UserMessage";

interface MessageItemProps {
  message: Message;
  onSourcesClick?: (messageId: string) => void;
  onRecommendationClick?: (recommendation: string) => void;
  onDatasetProposalConfirm?: (messageId: string) => void;
  onDatasetProposalReselect?: (messageId: string) => void;
  onDatasetProposalToggle?: (id: string, title: string) => void;
  selectedDatasetIds?: string[];
  /** A chat request is under way; proposal buttons wait for it. */
  isRequestPending?: boolean;
  isLastAIMessage?: boolean;
  isLatestProposal?: boolean;
}

export default function MessageItem({
  message,
  onSourcesClick,
  onRecommendationClick,
  onDatasetProposalConfirm,
  onDatasetProposalReselect,
  onDatasetProposalToggle,
  selectedDatasetIds,
  isRequestPending,
  isLastAIMessage = false,
  isLatestProposal,
}: MessageItemProps) {
  return (
    <div className="space-y-4">
      {message.type === "user" ? (
        <UserMessage content={message.content} />
      ) : (
        <AIMessage
          message={message}
          onSourcesClick={() => onSourcesClick?.(message.id)}
          onRecommendationClick={onRecommendationClick}
          onDatasetProposalConfirm={() =>
            onDatasetProposalConfirm?.(message.id)
          }
          onDatasetProposalReselect={() =>
            onDatasetProposalReselect?.(message.id)
          }
          onDatasetProposalToggle={onDatasetProposalToggle}
          selectedDatasetIds={selectedDatasetIds}
          isRequestPending={isRequestPending}
          isLastAIMessage={isLastAIMessage}
          isLatestProposal={isLatestProposal}
        />
      )}
    </div>
  );
}
