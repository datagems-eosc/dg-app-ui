import { ErrorMessage, hasDetails } from "@ui/ErrorMessage";
import Markdown from "@ui/Markdown";
import { Notice } from "@ui/Notice";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ApiErrorMessage } from "@/lib/apiErrors";
import type { ShownError } from "@/lib/gatewayError";
import type { AnswerPart } from "@/types/chat";
import { AnswerSection } from "./AnswerSection";
import { MarkdownTable } from "./MarkdownTable";

interface AnswerPartsProps {
  parts: AnswerPart[];
  hasMissingPart?: boolean;
  error?: ShownError;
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
    case "text":
      return (
        <p className="whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-white p-4 text-body-16-regular text-gray-750">
          {part.text}
        </p>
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

function MissingPartNote({ error }: { error?: ShownError }) {
  const text = ApiErrorMessage.ANSWER_PART_FAILED;
  if (!error) return <Notice tone="neutral" title={text} />;
  const icon = !hasDetails(error);
  const message = <ErrorMessage error={error} />;
  return error.text === text ? (
    <Notice tone="neutral" icon={icon} title={message} />
  ) : (
    <Notice tone="neutral" icon={icon} title={text} body={message} />
  );
}

export function AnswerParts({
  parts,
  hasMissingPart,
  error,
}: AnswerPartsProps) {
  return (
    <div className="flex flex-col gap-4">
      {parts.map((part, index) => (
        <ErrorBoundary
          key={`${part.type}-${index}`}
          fallback={<MissingPartNote />}
        >
          <AnswerPartView part={part} />
        </ErrorBoundary>
      ))}
      {hasMissingPart && <MissingPartNote error={error} />}
    </div>
  );
}
