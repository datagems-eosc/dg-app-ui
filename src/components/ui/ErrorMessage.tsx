"use client";

import { Check, Copy, Info, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useModalFocus } from "@/hooks/useModalFocus";
import type { ErrorChainEntry, ShownError } from "@/lib/gatewayError";
import { Button } from "./Button";

const COPIED_FOR_MS = 2000;

export const hasDetails = ({ reference, chain = [] }: ShownError): boolean =>
  reference !== undefined ||
  chain.length > 1 ||
  chain.some((entry) => entry.correlationId !== undefined);

const chainEntryLines = (entry: ErrorChainEntry, depth: number): string[] => {
  const indent = "   ".repeat(Math.max(depth - 1, 0));
  const lead = depth === 0 ? "" : `${indent}└─ `;
  const pad = depth === 0 ? "" : `${indent}   `;
  return entry.correlationId === undefined
    ? [`${lead}${entry.message}`]
    : [`${lead}${entry.message}`, `${pad}Reference: ${entry.correlationId}`];
};

const detailsText = (error: ShownError): string =>
  error.reference !== undefined
    ? `${error.text}\nReference: ${error.reference}`
    : (error.chain ?? []).flatMap(chainEntryLines).join("\n");

function ReferenceLine({ id }: { id: string }) {
  return (
    <p className="mt-0.5 text-slate-500">
      Reference:{" "}
      <span className="inline-block max-w-full select-all">{id}</span>
    </p>
  );
}

function ChainEntry({
  entries: [entry, ...causes],
  nested = false,
}: {
  entries: readonly ErrorChainEntry[];
  nested?: boolean;
}) {
  if (entry === undefined) return null;
  return (
    <li
      className={
        nested
          ? "relative pt-4 pl-4 before:absolute before:top-0 before:left-0 before:h-6 before:w-3 before:border-b before:border-l before:border-slate-400"
          : undefined
      }
    >
      <p>{entry.message}</p>
      {entry.correlationId !== undefined && (
        <ReferenceLine id={entry.correlationId} />
      )}
      {causes.length > 0 && (
        <ul className="ml-1.5">
          <ChainEntry entries={causes} nested />
        </ul>
      )}
    </li>
  );
}

function ErrorDetails({ error }: { error: ShownError }) {
  if (error.reference !== undefined) {
    return (
      <>
        <p>{error.text}</p>
        <ReferenceLine id={error.reference} />
      </>
    );
  }
  return (
    <ul>
      <ChainEntry entries={error.chain ?? []} />
    </ul>
  );
}

function CopyDetailsButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_FOR_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Button
      variant="outline"
      size="icon"
      onClick={copy}
      aria-label={copied ? "Copied" : "Copy error details"}
      title={copied ? "Copied" : "Copy error details"}
    >
      {copied ? (
        <Check className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Copy className="h-4 w-4" aria-hidden="true" />
      )}
    </Button>
  );
}

function ErrorDetailsBlock({ error }: { error: ShownError }) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
        <span className="text-xs text-slate-500">error</span>
        <CopyDetailsButton text={detailsText(error)} />
      </div>
      <div className="bg-slate-50 px-3 py-3 font-mono text-xs text-slate-850">
        <ErrorDetails error={error} />
      </div>
    </div>
  );
}

function ErrorDetailsModal({
  error,
  onClose,
}: {
  error: ShownError;
  onClose: () => void;
}) {
  const titleId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  useModalFocus({ active: true, containerRef, onEscape: onClose });

  return createPortal(
    <div
      className="fixed inset-0 z-[10001] flex items-center justify-center bg-black/60"
      onClick={(event) => event.target === event.currentTarget && onClose()}
      role="presentation"
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="w-full max-w-[95%] rounded-lg bg-white shadow-md focus:outline-none sm:max-w-[468px]"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4.5">
          <h2 id={titleId} className="text-H6-18-semibold text-slate-850">
            Error details
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="cursor-pointer rounded-sm p-2 transition-colors hover:bg-slate-100"
          >
            <X className="h-5 w-5 text-icon" aria-hidden="true" />
          </button>
        </div>
        <div className="p-4 text-left sm:p-6">
          <ErrorDetailsBlock error={error} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ErrorWithDetails({ error }: { error: ShownError }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      {error.text}{" "}
      <button
        type="button"
        aria-label="Show error details"
        title="Show error details"
        onClick={() => setOpen(true)}
        className="inline-flex cursor-pointer rounded-full align-[calc(0.36em_-_10px)] hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
      >
        <Info className="h-5 w-5" aria-hidden="true" />
      </button>
      {open && (
        <ErrorDetailsModal error={error} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

export function ErrorMessage({ error }: { error: ShownError }) {
  return hasDetails(error) ? (
    <ErrorWithDetails error={error} />
  ) : (
    <>{error.text}</>
  );
}
