"use client";

import RcaiMarkdown from "@/components/RcaiChat/RcaiMarkdown";

interface AIMessageContentProps {
  content: string;
}

/** The answer text; its data has its own panel (`AnswerSection`). */
export function AIMessageContent({ content }: AIMessageContentProps) {
  return (
    <div className="w-full max-w-full">
      <div className="text-body-16-regular text-gray-750 break-words overflow-hidden">
        <RcaiMarkdown content={content} />
      </div>
    </div>
  );
}
