import Markdown from "@ui/Markdown";
import { Notice } from "@ui/Notice";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import type { AnswerPart } from "@/types/chat";
import { AnswerSection } from "./AnswerSection";
import { MarkdownTable } from "./MarkdownTable";

interface AnswerPartsProps {
  parts: AnswerPart[];
  hasMissingPart?: boolean;
}

const MARKDOWN_COMPONENTS = { table: MarkdownTable };

function AnswerPartView({ part }: { part: AnswerPart }) {
  switch (part.type) {
    case "table":
      return <AnswerSection part={part} />;
    case "markdown":
      return (
        <Markdown
          generated
          content={part.markdown}
          components={MARKDOWN_COMPONENTS}
          className="break-words rounded-xl border border-slate-200 bg-white p-4 text-body-16-regular text-gray-750 has-[>[data-markdown-table]:only-child]:contents"
        />
      );
    case "noRows":
      return <Notice tone="neutral" title="No rows returned." />;
    case "unsupported":
      return (
        <Notice
          tone="neutral"
          title="This part of the answer can't be shown yet."
        />
      );
  }
}

const missingPartNote = (
  <Notice tone="neutral" title="Part of this answer couldn't be loaded." />
);

export function AnswerParts({ parts, hasMissingPart }: AnswerPartsProps) {
  return (
    <div className="flex flex-col gap-4">
      {parts.map((part, index) => (
        <ErrorBoundary key={`${part.type}-${index}`} fallback={missingPartNote}>
          <AnswerPartView part={part} />
        </ErrorBoundary>
      ))}
      {hasMissingPart && missingPartNote}
    </div>
  );
}
