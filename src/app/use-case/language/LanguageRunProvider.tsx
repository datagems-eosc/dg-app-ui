"use client";

import { useSession } from "next-auth/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  beginRun,
  clearRun,
  getBrowserSessionStorage,
  invalidateRuns,
  isCurrentRun,
  type LanguageRun,
  type RunTicket,
  readRun,
  saveRun,
} from "@/lib/languageAnalysis/runStore";
import { readablePrincipalId } from "@/lib/sessionPrincipal";

export type LanguageRunStatus = "unknown" | "none" | "unreadable" | "run";

export interface LanguageRunValue {
  status: LanguageRunStatus;
  running: boolean;
  run: LanguageRun | null;
  startRun: () => RunTicket;
  finishRun: (ticket: RunTicket, run: LanguageRun) => boolean;
  failRun: (ticket: RunTicket) => void;
  analysisReady: boolean;
  markAnalysisSeen: () => void;
}

type Stored =
  | { status: "unknown" | "none" | "unreadable"; run: null }
  | { status: "run"; run: LanguageRun };

const UNKNOWN: Stored = { status: "unknown", run: null };

const LanguageRunContext = createContext<LanguageRunValue | null>(null);

export function LanguageRunProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { data: session, status: sessionStatus } = useSession();
  const principalId = readablePrincipalId(session?.user?.id);
  const [stored, setStored] = useState<Stored>(UNKNOWN);
  const [running, setRunning] = useState(false);
  const [analysisReady, setAnalysisReady] = useState(false);
  const currentPrincipal = useRef(principalId);

  useEffect(() => {
    currentPrincipal.current = principalId;
    return () => {
      invalidateRuns();
      setRunning(false);
      setAnalysisReady(false);
    };
  }, [principalId]);

  useEffect(() => {
    if (sessionStatus === "loading") {
      setStored(UNKNOWN);
      return;
    }
    const storage = getBrowserSessionStorage();
    if (sessionStatus === "unauthenticated") clearRun(storage);
    const outcome = readRun(storage, principalId);
    setStored(
      outcome.kind === "run"
        ? { status: "run", run: outcome.run }
        : { status: outcome.kind, run: null },
    );
  }, [sessionStatus, principalId]);

  const startRun = useCallback(() => {
    setRunning(true);
    setAnalysisReady(false);
    return beginRun();
  }, []);

  const settle = useCallback((ticket: RunTicket): boolean => {
    if (!isCurrentRun(ticket)) return false;
    invalidateRuns();
    setRunning(false);
    return true;
  }, []);

  const finishRun = useCallback(
    (ticket: RunTicket, run: LanguageRun) => {
      if (!settle(ticket)) return false;
      const saved = saveRun(
        getBrowserSessionStorage(),
        currentPrincipal.current,
        run,
      );
      if (saved) {
        setStored({ status: "run", run });
        setAnalysisReady(true);
      }
      return saved;
    },
    [settle],
  );

  const markAnalysisSeen = useCallback(() => setAnalysisReady(false), []);

  const value = useMemo<LanguageRunValue>(
    () => ({
      ...stored,
      running,
      startRun,
      finishRun,
      failRun: settle,
      analysisReady,
      markAnalysisSeen,
    }),
    [
      stored,
      running,
      startRun,
      finishRun,
      settle,
      analysisReady,
      markAnalysisSeen,
    ],
  );

  return (
    <LanguageRunContext.Provider value={value}>
      {children}
    </LanguageRunContext.Provider>
  );
}

export function useLanguageRun(): LanguageRunValue {
  const value = useContext(LanguageRunContext);
  if (!value) {
    throw new Error("useLanguageRun must be used inside LanguageRunProvider");
  }
  return value;
}

export { LanguageRunContext };
