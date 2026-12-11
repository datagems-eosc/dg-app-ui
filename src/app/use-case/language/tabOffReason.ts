import type { LanguageRunStatus } from "./LanguageRunProvider";

export type LanguageTab =
  | "home"
  | "question"
  | "analysis"
  | "answer"
  | "datasets";

export function tabOffReason(
  tab: LanguageTab,
  { status, running }: { status: LanguageRunStatus; running: boolean },
): string | null {
  if (tab === "analysis") {
    if (running) return "Opens when the analysis is ready";
    return status === "run" || status === "unreadable"
      ? null
      : "Opens after you run an analysis";
  }
  if (tab === "answer") {
    return running ? "Opens when the answer is ready" : "No answer to show";
  }
  return null;
}
