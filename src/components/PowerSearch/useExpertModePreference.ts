"use client";

import { useEffect, useState } from "react";

/**
 * The Expert mode switch in the chat input: a display preference only.
 * Whether SQL can be seen and run is decided by `usePowerSearchAccess`.
 */
export function useExpertModePreference(): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    try {
      setEnabled(window.localStorage.getItem("expertMode") === "1");
    } catch {
      setEnabled(false);
    }
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ enabled?: unknown }>).detail;
      setEnabled(Boolean(detail?.enabled));
    };
    window.addEventListener("expert-mode-change", handler);
    return () => window.removeEventListener("expert-mode-change", handler);
  }, []);

  return enabled;
}
