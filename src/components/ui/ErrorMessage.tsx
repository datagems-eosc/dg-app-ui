"use client";

import { Info, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useModalFocus } from "@/hooks/useModalFocus";
import type { ShownError } from "@/lib/gatewayError";

const hasDetails = (error: ShownError): boolean =>
  error.reference !== undefined || (error.chain?.length ?? 0) > 1;

function ErrorDetails({ error }: { error: ShownError }) {
  if (error.reference !== undefined) {
    return (
      <>
        <p className="text-sm text-slate-850">{error.text}</p>
        <p className="mt-4 text-xs text-gray-750">Reference</p>
        <p className="mt-1 select-all break-all font-mono text-sm text-slate-850">
          {error.reference}
        </p>
      </>
    );
  }
  return (
    <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-850">
      {error.chain?.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ol>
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
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60"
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
          <ErrorDetails error={error} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function ErrorMessage({ error }: { error: ShownError }) {
  const [open, setOpen] = useState(false);

  if (!hasDetails(error)) return <>{error.text}</>;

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
