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

  function toggle({
    currentTarget: button,
    detail,
  }: React.MouseEvent<HTMLButtonElement>) {
    setExpanded(!expanded);
    for (const animation of button.getAnimations?.() ?? []) animation.cancel();
    if (!detail || matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;

    button.animate(
      { opacity: [0, 1], transform: ["translateY(4px)", "none"] },
      {
        delay: expanded ? 100 : 0,
        duration: 180,
        easing: "cubic-bezier(0.23, 1, 0.32, 1)",
        fill: "backwards",
      },
    );
  }

  if (data.status !== "ok") return <p role="status">{messages[data.status]}</p>;
  const topics = [...(data.keywords ?? [])].sort(
    (a, b) => (b.weight ?? 0) - (a.weight ?? 0),
  );
  if (!topics.length) return <p>{messages.no_keywords}</p>;
  const sources = new Set(
    topics.map((topic) => topic.source?.trim().toLowerCase()),
  );
  const known = [...sources].every(
    (source) => source === "session" || source === "orcid",
  );
  const description = !known
    ? "DataGEMS inferred these interests."
    : sources.size === 2
      ? "Inferred from your activity on DataGEMS and your ORCID record."
      : sources.has("orcid")
        ? "Inferred from your ORCID record."
        : "Inferred from your activity on DataGEMS.";
  return (
    <>
      <p className="mb-3 text-gray-650">{description}</p>
      <ul aria-label="Interests" className="flex flex-wrap items-center gap-2">
        {topics.map((topic, index) => (
          <li
            key={topic.value}
            className={index < visibleCount ? "min-w-0" : styles.extra}
            hidden={!expanded && index >= visibleCount}
          >
            <Chip color="info" className="max-w-full wrap-anywhere">
              {topic.value}
            </Chip>
          </li>
        ))}
        {topics.length > visibleCount && (
          <li className="flex">
            <ChipListToggle
              className="h-8 px-3"
              expanded={expanded}
              hiddenCount={topics.length - visibleCount}
              about="interests"
              onToggle={toggle}
            />
          </li>
        )}
      </ul>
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
      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="alert">
            <ErrorMessage
              error={ownCopy(
                error,
                data?.keywords?.length
                  ? "Couldn’t refresh interests. Showing previous results."
                  : messages.error,
              )}
            />
          </p>
          <Button variant="outline" onClick={reload}>
            Try again
          </Button>
        </div>
      ) : null}
      {data?.status === "pending" && !error ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <WorkingStatus messages={[messages.pending]} />
          <Button variant="outline" onClick={reload}>
            Refresh interests
          </Button>
        </div>
      ) : data && (!error || data.status === "ok") ? (
        <Topics data={data} />
      ) : error ? null : (
        <p role="status">Loading interests…</p>
      )}
    </section>
  );
}
