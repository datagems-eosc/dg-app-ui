"use client";

import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import type { Passage } from "@/lib/languageAnalysis/parse";

export interface AnswerSourcesProps {
  passages: Passage[];
  selectedIndex?: number;
  onSelect?: (index: number) => void;
}

const OPEN_DATASET_LINK =
  "inline-flex items-center justify-center gap-2 h-10 px-4 rounded-3xl shrink-0 shadow-s1 bg-white border border-slate-350 text-gray-750 text-sm font-medium hover:bg-slate-75 active:bg-slate-100 transition-all duration-200 ease-in-out focus-visible:ring-2 focus-visible:ring-offset-4 focus-visible:ring-offset-blue-850";

export function AnswerSources({
  passages,
  selectedIndex,
  onSelect,
}: AnswerSourcesProps) {
  const [ownIndex, setOwnIndex] = useState(0);
  if (passages.length === 0) return null;

  const last = passages.length - 1;
  const index = Math.min(Math.max(selectedIndex ?? ownIndex, 0), last);
  const passage = passages[index];
  const select = (target: number) => {
    if (selectedIndex === undefined) setOwnIndex(target);
    onSelect?.(target);
  };

  return (
    <section
      aria-label="Sources"
      className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex-1 text-xl font-semibold text-slate-850 leading-[1.4]">
          Sources
        </h2>
        <div className="flex items-center gap-2 ml-auto">
          <span className="text-sm text-gray-650">
            {index + 1} of {passages.length}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Previous passage"
            disabled={index === 0}
            onClick={() => select(index - 1)}
            className="h-10 w-10"
          >
            <ChevronLeft size={16} aria-hidden />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Next passage"
            disabled={index === last}
            onClick={() => select(index + 1)}
            className="h-10 w-10"
          >
            <ChevronRight size={16} aria-hidden />
          </Button>
          {passage.datasetId && (
            <Link
              href={`/datasets/${encodeURIComponent(passage.datasetId)}`}
              className={OPEN_DATASET_LINK}
            >
              Open dataset
              <ArrowUpRight size={16} aria-hidden />
            </Link>
          )}
        </div>
      </div>
      <div aria-live="polite">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center justify-center shrink-0 min-w-6 h-6 px-1.5 rounded-full bg-sky-950 text-white font-medium text-xs">
              {index + 1}
            </span>
            {passage.title && (
              <h3 className="flex-1 min-w-0 text-base font-semibold text-slate-850 leading-[1.5]">
                {passage.title}
              </h3>
            )}
          </div>
          <blockquote className="border-l-2 border-slate-200 pl-3 text-sm text-gray-750 leading-[1.6] whitespace-pre-line">
            {passage.content}
          </blockquote>
        </div>
      </div>
    </section>
  );
}
