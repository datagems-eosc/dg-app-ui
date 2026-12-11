import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  LanguageRunContext,
  type LanguageRunStatus,
} from "../LanguageRunProvider";
import LanguageAnswerPage from "./page";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const renderPage = (status: LanguageRunStatus) =>
  render(
    <LanguageRunContext.Provider
      value={{
        status,
        running: false,
        run: null,
        startRun: vi.fn(),
        finishRun: vi.fn(() => true),
        failRun: vi.fn(),
        analysisReady: false,
        markAnalysisSeen: vi.fn(),
      }}
    >
      <LanguageAnswerPage />
    </LanguageRunContext.Provider>,
  );

describe("LanguageAnswerPage before an answer exists", () => {
  beforeEach(() => {
    router.replace.mockClear();
  });

  it.each<[LanguageRunStatus, string]>([
    ["run", "/use-case/language/analysis"],
    ["unreadable", "/use-case/language/analysis"],
    ["none", "/use-case/language/question"],
  ])("lands a %s user on %s", (status, target) => {
    renderPage(status);

    expect(router.replace).toHaveBeenCalledWith(target);
  });

  it("waits while the session loads", () => {
    const { container } = renderPage("unknown");

    expect(router.replace).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });
});
