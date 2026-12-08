"use client";

import { Tooltip } from "@ui/Tooltip";
import { useLayoutEffect } from "react";
import { cutMiddle } from "@/lib/datasetOverview";
import { cn } from "@/lib/utils";
import { rulerClass, useShortenedText } from "./folding";

interface ShortenedNameProps {
  name: string;
  className?: string;
  onCutChange?: (cut: boolean) => void;
}

/**
 * A name on one line, such as a file name as the profile gives it. A name that
 * does not fit loses its middle, so its start and extension stay; the whole
 * name stays in the tooltip and is what assistive technology reads.
 */
export function ShortenedName({
  name,
  className,
  onCutChange,
}: ShortenedNameProps) {
  const { box, ruler, shown } = useShortenedText(name, cutMiddle);

  const cut = shown !== name;
  useLayoutEffect(() => onCutChange?.(cut), [cut, onCutChange]);

  return (
    <span ref={box} className={cn("relative block min-w-0", className)}>
      <span ref={ruler} aria-hidden="true" className={rulerClass} />
      {cut ? (
        <>
          <span className="sr-only">{name}</span>
          <Tooltip content={name} className="max-w-full">
            <span data-shown aria-hidden="true" className="whitespace-nowrap">
              {shown}
            </span>
          </Tooltip>
        </>
      ) : (
        <span data-shown className="whitespace-nowrap">
          {shown}
        </span>
      )}
    </span>
  );
}
