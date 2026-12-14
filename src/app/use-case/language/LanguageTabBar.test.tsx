import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tabbableWithin } from "@/hooks/useModalFocus";
import {
  LanguageRunContext,
  type LanguageRunStatus,
  type LanguageRunValue,
} from "./LanguageRunProvider";
import LanguageTabBar from "./LanguageTabBar";

const pathname = vi.hoisted(() => ({ current: "/use-case/language/question" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

const renderBar = (
  status: LanguageRunStatus,
  running = false,
  analysisReady = false,
) => {
  const value: LanguageRunValue = {
    status,
    running,
    run: null,
    startRun: vi.fn(),
    finishRun: vi.fn(() => true),
    failRun: vi.fn(),
    analysisReady,
    markAnalysisSeen: vi.fn(),
  };
  return render(
    <LanguageRunContext.Provider value={value}>
      <LanguageTabBar />
    </LanguageRunContext.Provider>,
  );
};

const tab = (name: string) => screen.getByRole("link", { name });

describe("LanguageTabBar", () => {
  beforeEach(() => {
    pathname.current = "/use-case/language/question";
  });

  it("shows Home, Question, Analysis, Answer and Datasets in that order", () => {
    renderBar("run");

    const nav = screen.getByRole("navigation", { name: "Language" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Home", "Question", "Analysis", "Answer", "Datasets"]);
  });

  it("greys out Analysis and Answer before the first run: no link, no Tab stop, a tooltip", () => {
    const { container } = renderBar("none");

    for (const [name, tooltip] of [
      ["Analysis", "Opens after you run an analysis"],
      ["Answer", "No answer to show"],
    ]) {
      expect(tab(name)).toHaveAttribute("aria-disabled", "true");
      expect(tab(name)).not.toHaveAttribute("href");
      expect(tab(name)).toHaveAttribute("title", tooltip);
    }
    expect(tabbableWithin(container).map((el) => el.textContent)).toEqual([
      "Home",
      "Question",
      "Datasets",
    ]);
  });

  it("shows the running tooltips while an analysis runs", () => {
    renderBar("run", true);

    expect(tab("Analysis")).toHaveAttribute(
      "title",
      "Opens when the analysis is ready",
    );
    expect(tab("Answer")).toHaveAttribute(
      "title",
      "Opens when the answer is ready",
    );
  });

  it("links Analysis once a run is stored; Answer stays greyed out", () => {
    renderBar("run");

    expect(tab("Analysis")).toHaveAttribute(
      "href",
      "/use-case/language/analysis",
    );
    expect(tab("Analysis")).not.toHaveAttribute("aria-disabled");
    expect(tab("Answer")).toHaveAttribute("aria-disabled", "true");
    expect(tab("Answer")).toHaveAttribute("title", "No answer to show");
  });

  it("says Analysis ready, with a tooltip, while a finished run has not been opened", () => {
    renderBar("run", false, true);

    expect(screen.getByRole("status")).toHaveTextContent("Analysis ready");
    expect(screen.getByTitle("Analysis ready")).toBeInTheDocument();
  });

  it("says nothing once the run has been opened or while Analysis is open", () => {
    const { unmount } = renderBar("run", false, false);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    unmount();

    pathname.current = "/use-case/language/analysis";
    renderBar("run", false, true);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("marks the active tab as the current page", () => {
    pathname.current = "/use-case/language/analysis";
    renderBar("run");

    expect(tab("Analysis")).toHaveAttribute("aria-current", "page");
    expect(tab("Question")).not.toHaveAttribute("aria-current");
  });

  it("lets the tab group scroll sideways instead of widening the page", () => {
    renderBar("run");

    expect(tab("Home").parentElement).toHaveClass("overflow-x-auto", "min-w-0");
  });

  it("keeps Analysis ready in view beside the scrolling tabs on a narrow row", () => {
    renderBar("run", false, true);

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Analysis ready");
    expect(within(status).getByTitle("Analysis ready")).toBeInTheDocument();
    expect(status.closest(".overflow-x-auto")).toBeNull();
    expect(status).toHaveClass("shrink-0");
    expect(status.parentElement).toContainElement(tab("Home"));
  });
});
