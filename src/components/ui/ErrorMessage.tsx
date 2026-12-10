"use client";

import { Info } from "lucide-react";
import { useState } from "react";
import type { ShownError } from "@/lib/gatewayError";

const focusOnReveal = (node: HTMLElement | null) => node?.focus();

export function ErrorMessage({ error }: { error: ShownError }) {
  const [revealed, setRevealed] = useState(false);

  if (error.reference === undefined) return <>{error.text}</>;

  return (
    <>
      {error.text}{" "}
      {revealed ? (
        <span ref={focusOnReveal} tabIndex={-1} className="outline-none">
          Reference:{" "}
          <span className="whitespace-nowrap">{error.reference}</span>
        </span>
      ) : (
        <button
          type="button"
          aria-label="Show reference"
          title="Show reference"
          onClick={() => setRevealed(true)}
          className="inline-flex cursor-pointer rounded-full align-middle hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
        >
          <Info className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </>
  );
}
