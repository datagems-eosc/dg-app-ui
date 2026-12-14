import { describe, expect, it } from "vitest";
import type { LanguageRunStatus } from "./LanguageRunProvider";
import { type LanguageTab, tabOffReason } from "./tabOffReason";

const reasons = (status: LanguageRunStatus, running: boolean) => ({
  analysis: tabOffReason("analysis", { status, running }),
  answer: tabOffReason("answer", { status, running }),
});

describe("tabOffReason", () => {
  it("greys Analysis and Answer before the first run", () => {
    expect(reasons("none", false)).toEqual({
      analysis: "Opens after you run an analysis",
      answer: "No answer to show",
    });
  });

  it.each<LanguageRunStatus>(["none", "run", "unreadable"])(
    "greys both while an analysis runs (status %s)",
    (status) => {
      expect(reasons(status, true)).toEqual({
        analysis: "Opens when the analysis is ready",
        answer: "Opens when the answer is ready",
      });
    },
  );

  it.each<LanguageRunStatus>(["run", "unreadable"])(
    "enables Analysis once a run is stored (status %s); Answer stays grey",
    (status) => {
      expect(reasons(status, false)).toEqual({
        analysis: null,
        answer: "No answer to show",
      });
    },
  );

  it("greys both with the no-run tooltips while the session loads", () => {
    expect(reasons("unknown", false)).toEqual({
      analysis: "Opens after you run an analysis",
      answer: "No answer to show",
    });
  });

  it.each<LanguageTab>(["home", "question", "datasets"])(
    "never greys %s",
    (tab) => {
      expect(tabOffReason(tab, { status: "none", running: true })).toBeNull();
    },
  );
});
