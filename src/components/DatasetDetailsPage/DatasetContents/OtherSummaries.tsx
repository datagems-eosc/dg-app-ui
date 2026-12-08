"use client";

import { Button } from "@ui/Button";
import { FoldedChipList } from "@ui/FoldedChipList";
import { Input } from "@ui/Input";
import Markdown from "@ui/Markdown";
import { ChevronDown, Search as SearchIcon } from "lucide-react";
import { useId, useState } from "react";
import type { ContentSummary } from "@/lib/datasetContents";

const PAGE = 10;

/**
 * Summaries the profile links to no file, sheet or table. They stay out of
 * the file card, which shows only what the profile ties to the selection.
 */
export default function OtherSummaries({
  summaries,
}: {
  summaries: ContentSummary[];
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  if (summaries.length === 0) return null;
  const needle = query.trim().toLowerCase();
  const matches = needle
    ? summaries.filter(({ name, summary, keywords }) =>
        [name, summary, ...keywords].some((text) =>
          text?.toLowerCase().includes(needle),
        ),
      )
    : summaries;
  const shown = matches.slice(0, limit);

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="min-w-0 overflow-clip rounded-2xl border border-slate-200 bg-white"
    >
      <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <h3
          id={`${id}-title`}
          className="text-base leading-6 font-semibold text-gray-750"
        >
          Other summaries
          <span className="ml-2 text-sm font-normal text-gray-650">
            {summaries.length.toLocaleString("en-US")}
          </span>
        </h3>
        {summaries.length > PAGE && (
          <div className="w-full shrink-0 sm:w-60">
            <Input
              type="search"
              aria-label="Search summaries"
              placeholder="Search summaries"
              icon={
                <SearchIcon aria-hidden="true" className="size-4 text-icon" />
              }
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setLimit(PAGE);
              }}
            />
          </div>
        )}
      </div>
      <ul className="divide-y divide-slate-200">
        {shown.map(({ id: key, name, summary, keywords }) => (
          <li key={key}>
            <details className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-4 px-4 py-2 text-sm leading-6 hover:bg-slate-75 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-850 sm:px-5 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1 truncate font-medium text-gray-750">
                  {name ?? "Unnamed"}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 text-icon transition-transform group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="flex flex-col gap-3 px-4 pb-4 sm:px-5">
                {summary && (
                  <Markdown
                    content={summary}
                    className="max-w-[75ch] text-sm leading-6 text-gray-750"
                  />
                )}
                {keywords.length > 0 && (
                  <dl className="flex min-w-0 flex-col gap-1.5">
                    <dt className="text-sm leading-5 text-gray-650">
                      Keywords
                    </dt>
                    <dd className="min-w-0">
                      <FoldedChipList items={keywords} label="Keywords" />
                    </dd>
                  </dl>
                )}
              </div>
            </details>
          </li>
        ))}
      </ul>
      {(needle || matches.length > PAGE) && (
        <div className="flex min-h-13 items-center justify-between gap-4 border-t border-slate-200 px-4 py-2 text-sm text-gray-650 sm:px-5">
          <p role="status">
            {matches.length === 0
              ? "No summaries found"
              : `Showing ${shown.length.toLocaleString("en-US")} of ${matches.length.toLocaleString("en-US")}`}
          </p>
          {matches.length > shown.length && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setLimit(limit + PAGE)}
            >
              Show more
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
