"use client";

import { Tooltip } from "@ui/Tooltip";
import { ExternalLink } from "lucide-react";
import { cutAddress, shortUrl } from "@/lib/datasetOverview";
import { cn } from "@/lib/utils";
import { rulerClass, useShortenedText } from "./folding";

/** Width kept for the external-link icon and its gap. */
const ICON_SPACE = 22;

interface ShortenedLinkProps {
  href: string;
  className?: string;
}

/**
 * An external address on one line. A long one loses the middle of its path
 * and keeps its host; the whole address stays in the tooltip and in the
 * link's accessible name.
 */
export function ShortenedLink({ href, className }: ShortenedLinkProps) {
  const text = shortUrl(href);
  const { box, ruler, shown } = useShortenedText(text, cutAddress, ICON_SPACE);

  const link = (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${href} (opens in a new tab)`}
      className="relative inline-flex max-w-full items-center gap-1.5 rounded-sm whitespace-nowrap text-gray-750 underline underline-offset-4 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-850 max-lg:after:absolute max-lg:after:-inset-y-2.5 max-lg:after:inset-x-0"
    >
      <span data-shown>{shown}</span>
      <ExternalLink
        aria-hidden="true"
        className="size-3.5 shrink-0 text-icon"
      />
    </a>
  );

  return (
    <span ref={box} className={cn("relative block min-w-0", className)}>
      <span ref={ruler} aria-hidden="true" className={rulerClass} />
      {shown === text ? (
        link
      ) : (
        <Tooltip content={href} className="max-w-full">
          {link}
        </Tooltip>
      )}
    </span>
  );
}
