import { Button } from "@ui/Button";
import { Chip } from "@ui/Chip";
import { ErrorMessage } from "@ui/ErrorMessage";
import { ChipListToggle } from "@ui/FoldedChipList";
import { WorkingStatus } from "@ui/WorkingStatus";
import { useState } from "react";
import { ownCopy } from "@/lib/gatewayError";
import type { Interests } from "@/lib/userProfile";

import styles from "./InterestList.module.css";

const visibleCount = 5;
const messages = {
  error: "Interests are unavailable.",
  pending: "Your interests are being updated.",
  no_queries: "Your interests will appear after you search.",
  no_profile: "Your profile isn’t ready yet.",
  no_keywords: "No interests identified yet.",
};
function Topics({ data }: { data: Interests }) {
  const [expanded, setExpanded] = useState(false);
  if (data.status === "pending")
    return <WorkingStatus messages={[messages.pending]} />;
  if (data.status !== "ok") return <p role="status">{messages[data.status]}</p>;
  const topics = [...(data.keywords ?? [])].sort(
    (a, b) => (b.weight ?? 0) - (a.weight ?? 0),
  );
  if (!topics.length) return <p>{messages.no_keywords}</p>;
  const sources = new Set(topics.map((topic) => topic.source?.toLowerCase()));
  const source = sources.has("orcid")
    ? sources.size === 1
      ? "your ORCID record"
      : "your activity on DataGEMS and your ORCID record"
    : "your activity on DataGEMS";
  function renderTopic(topic: (typeof topics)[number]) {
    return (
      <li className="min-w-0" key={topic.value}>
        <Chip color="info" className="max-w-full wrap-anywhere">
          {topic.value}
        </Chip>
      </li>
    );
  }
  return (
    <>
      <p className="mb-3 text-gray-650">Inferred from {source}.</p>
      <ul aria-label="Interests" className="flex flex-wrap items-center gap-2">
        {topics.slice(0, visibleCount).map(renderTopic)}
        {topics.length > visibleCount && (
          <li className={styles.toggle}>
            <ChipListToggle
              expanded={expanded}
              hiddenCount={topics.length - visibleCount}
              about="interests"
              onToggle={() => setExpanded((open) => !open)}
            />
          </li>
        )}
      </ul>
      {topics.length > visibleCount && (
        <div className={styles.more} inert={!expanded} aria-hidden={!expanded}>
          <div className="min-h-0 overflow-hidden">
            <ul
              aria-label="More interests"
              className="flex flex-wrap gap-2 pt-2"
            >
              {topics.slice(visibleCount).map(renderTopic)}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
export function InterestList({
  data,
  error,
  reload,
}: {
  data?: Interests;
  error?: unknown;
  reload: () => void;
}) {
  return (
    <section aria-label="Your interests" className="pb-6 sm:pb-0">
      <h2 className="mb-4 border-b border-slate-200 pb-4 text-base font-semibold">
        Your interests
      </h2>
      {error || data?.status === "error" ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="alert">
            <ErrorMessage error={ownCopy(error, messages.error)} />
          </p>
          <Button variant="outline" onClick={reload}>
            Try again
          </Button>
        </div>
      ) : data ? (
        <Topics data={data} />
      ) : (
        <p role="status">Loading interests…</p>
      )}
    </section>
  );
}
