import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  envelopedEmpty,
  envelopedWithData,
  unrecognizedEnvelope,
} from "@/lib/languageAnalysis/fixtures";
import { saveRun } from "@/lib/languageAnalysis/runStore";
import { LanguageRunProvider, useLanguageRun } from "../LanguageRunProvider";
import LanguageAnalysisPage from "./page";

/**
 * Composition proof for the Analysis Workspace: the stored linguistic-features
 * response goes through the real adapter and aggregation. Payloads are the
 * Gateway-shaped fixtures from `src/lib/languageAnalysis/fixtures.ts`.
 */

const router = vi.hoisted(() => ({
  push: vi.fn(),
  back: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const session = vi.hoisted(() => ({
  current: {
    status: "authenticated",
    data: { user: { id: "user-a" } } as { user: { id: string } } | null,
  },
}));
vi.mock("next-auth/react", () => ({ useSession: () => session.current }));

const mockLogWarn = vi.hoisted(() => vi.fn());
vi.mock("@/lib/logger", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/logger")>()),
  logWarn: mockLogWarn,
}));

const mockSaveOriginalFile = vi.hoisted(() => vi.fn());
vi.mock("@/lib/fileDownload", () => ({
  saveOriginalFile: mockSaveOriginalFile,
}));

const EMPTY_MESSAGE = "No results for this feature.";

const store = (result: unknown, principalId = "user-a") =>
  saveRun(sessionStorage, principalId, {
    query: "Vienna",
    features: {
      termFrequency: true,
      sentimentProfile: true,
      collocations: true,
    },
    result,
  });

const renderPage = () =>
  render(
    <LanguageRunProvider>
      <LanguageAnalysisPage />
    </LanguageRunProvider>,
  );

describe("LanguageAnalysisPage", () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockLogWarn.mockClear();
    router.replace.mockClear();
    session.current = {
      status: "authenticated",
      data: { user: { id: "user-a" } },
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("clears the Analysis ready news once the analysis is shown", async () => {
    function FinishedRunThenAnalysis() {
      const { status, finishRun, startRun, analysisReady } = useLanguageRun();
      const [open, setOpen] = useState(false);
      return (
        <>
          <output aria-label="ready">{String(analysisReady)}</output>
          <button
            type="button"
            disabled={status === "unknown"}
            onClick={() =>
              finishRun(startRun(), {
                query: "Vienna",
                features: {
                  termFrequency: true,
                  sentimentProfile: true,
                  collocations: true,
                },
                result: envelopedWithData,
              })
            }
          >
            finish run
          </button>
          <button type="button" onClick={() => setOpen(true)}>
            open analysis
          </button>
          {open && <LanguageAnalysisPage />}
        </>
      );
    }
    render(
      <LanguageRunProvider>
        <FinishedRunThenAnalysis />
      </LanguageRunProvider>,
    );
    const finish = screen.getByRole("button", { name: "finish run" });
    await vi.waitFor(() => expect(finish).toBeEnabled());
    fireEvent.click(finish);
    expect(screen.getByLabelText("ready")).toHaveTextContent("true");

    fireEvent.click(screen.getByRole("button", { name: "open analysis" }));

    await vi.waitFor(() =>
      expect(screen.getByLabelText("ready")).toHaveTextContent("false"),
    );
  });

  it("clears the Analysis ready news for a run that finishes while Analysis is open", async () => {
    store(envelopedWithData);
    function AnalysisOpenDuringRun() {
      const { status, finishRun, startRun, analysisReady } = useLanguageRun();
      return (
        <>
          <output aria-label="ready">{String(analysisReady)}</output>
          <button
            type="button"
            disabled={status !== "run"}
            onClick={() =>
              finishRun(startRun(), {
                query: "Lisbon",
                features: {
                  termFrequency: true,
                  sentimentProfile: true,
                  collocations: true,
                },
                result: envelopedWithData,
              })
            }
          >
            finish run
          </button>
          <LanguageAnalysisPage />
        </>
      );
    }
    render(
      <LanguageRunProvider>
        <AnalysisOpenDuringRun />
      </LanguageRunProvider>,
    );
    const finish = screen.getByRole("button", { name: "finish run" });
    await vi.waitFor(() => expect(finish).toBeEnabled());

    fireEvent.click(finish);

    expect(await screen.findByText("Lisbon")).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.getByLabelText("ready")).toHaveTextContent("false"),
    );
  });

  it("shows panel data for the enveloped Gateway response", async () => {
    store(envelopedWithData);
    renderPage();

    expect(await screen.findByText("vienna")).toBeInTheDocument();
    expect(screen.getByText("old town")).toBeInTheDocument();
    expect(screen.getByText("Vienna lies on the Danube.")).toBeInTheDocument();
    expect(screen.getByText("2 docs")).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_MESSAGE)).not.toBeInTheDocument();
  });

  it("shows placeholders, not an error, for a valid empty result", async () => {
    store(envelopedEmpty);
    renderPage();

    expect(await screen.findAllByText(EMPTY_MESSAGE)).toHaveLength(4);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows an error instead of placeholders for an unrecognized response", async () => {
    const warn = vi.spyOn(console, "warn");
    store(unrecognizedEnvelope);
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We could not read this analysis",
    );
    expect(screen.queryByText(EMPTY_MESSAGE)).not.toBeInTheDocument();
    expect(warn).not.toHaveBeenCalled();
    expect(mockLogWarn).toHaveBeenCalledTimes(1);
    expect(mockLogWarn.mock.calls[0][1]).toMatchObject({ unknownKeyCount: 2 });
    expect(JSON.stringify(mockLogWarn.mock.calls)).not.toMatch(/Vienna|items/);
  });

  it("keeps the question in the header above the error", async () => {
    store(unrecognizedEnvelope);
    renderPage();

    await screen.findByRole("alert");
    expect(screen.getByText("Vienna")).toBeInTheDocument();
  });

  it("lands on Question when the user has no stored run", async () => {
    renderPage();

    await vi.waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        "/use-case/language/question",
      ),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("lands on Question instead of showing another user's run", async () => {
    store(envelopedWithData, "user-b");
    renderPage();

    await vi.waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        "/use-case/language/question",
      ),
    );
    expect(screen.queryByText("vienna")).not.toBeInTheDocument();
  });

  it("hides the previous user's panels once the run is gone", async () => {
    store(envelopedWithData);
    const view = renderPage();
    expect(await screen.findByText("vienna")).toBeInTheDocument();

    session.current = {
      status: "authenticated",
      data: { user: { id: "user-b" } },
    };
    view.rerender(
      <LanguageRunProvider>
        <LanguageAnalysisPage />
      </LanguageRunProvider>,
    );

    await vi.waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        "/use-case/language/question",
      ),
    );
    expect(screen.queryByText("vienna")).not.toBeInTheDocument();
    expect(screen.queryByText("Vienna")).not.toBeInTheDocument();
  });

  it("waits without redirecting while the session loads", async () => {
    store(envelopedWithData);
    session.current = { status: "loading", data: null };
    renderPage();

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.queryByText("vienna")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the error for a stored entry that is not valid JSON", async () => {
    sessionStorage.setItem("language_analysis", "{not json");
    renderPage();

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(mockLogWarn).toHaveBeenCalledTimes(1);
    expect(mockLogWarn.mock.calls[0][1]).toMatchObject({
      valueType: "invalid-json",
    });
    expect(JSON.stringify(mockLogWarn.mock.calls)).not.toMatch(/not json/);
  });
});

describe("LanguageAnalysisPage download", () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockSaveOriginalFile.mockClear();
    session.current = {
      status: "authenticated",
      data: { user: { id: "user-a" } },
    };
  });

  const downloadButton = () =>
    screen.getByRole("button", { name: "Download analysis" });

  const menuChoice = (name: string) =>
    within(screen.getByRole("menuitem", { name })).getByRole("button");

  const readText = (blob: Blob) =>
    new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });

  const savedFile = async () => {
    expect(mockSaveOriginalFile).toHaveBeenCalledTimes(1);
    const [blob, name] = mockSaveOriginalFile.mock.calls[0] as [Blob, string];
    return { type: blob.type, text: await readText(blob), name };
  };

  it("saves the passages with their features as JSON", async () => {
    const user = userEvent.setup();
    store(envelopedWithData);
    renderPage();
    await screen.findByText("vienna");

    await user.click(downloadButton());
    await user.click(menuChoice("Download JSON"));

    const file = await savedFile();
    expect(file.name).toMatch(/^language-analysis-\d{4}-\d{2}-\d{2}\.json$/);
    expect(file.type).toBe("application/json");
    const exported = JSON.parse(file.text);
    expect(exported.question).toBe("Vienna");
    expect(
      exported.passages.map((p: { similarity: number }) => p.similarity),
    ).toEqual([0.88, 0.71]);
  });

  it("saves one CSV row per passage", async () => {
    const user = userEvent.setup();
    store(envelopedWithData);
    renderPage();
    await screen.findByText("vienna");

    await user.click(downloadButton());
    await user.click(menuChoice("Download CSV"));

    const file = await savedFile();
    expect(file.name).toMatch(/^language-analysis-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(file.type).toBe("text/csv;charset=utf-8");
    expect(file.text.split("\r\n")).toHaveLength(3);
  });

  it("opens the menu and moves between the choices with the keyboard", async () => {
    const user = userEvent.setup();
    store(envelopedWithData);
    renderPage();
    await screen.findByText("vienna");

    downloadButton().focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{ArrowDown}");
    await vi.waitFor(() =>
      expect(screen.getByRole("menu")).toContainElement(
        document.activeElement as HTMLElement,
      ),
    );
    await user.keyboard("{ArrowDown}");
    await vi.waitFor(() => expect(menuChoice("Download CSV")).toHaveFocus());
    await user.keyboard("{Enter}");

    expect((await savedFile()).name).toMatch(/\.csv$/);
  });

  it("disables Download for a result without passages", async () => {
    store(envelopedEmpty);
    renderPage();
    await screen.findAllByText(EMPTY_MESSAGE);

    expect(downloadButton()).toBeDisabled();
  });

  it("disables Download for a response it cannot read", async () => {
    store(unrecognizedEnvelope);
    renderPage();
    await screen.findByRole("alert");

    expect(downloadButton()).toBeDisabled();
  });
});
