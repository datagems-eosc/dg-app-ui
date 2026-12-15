import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { gatewayErrorFromResponse } from "@/lib/gatewayError";
import {
  CAUSE_CORRELATION_ID,
  CORRELATION_ID,
  commonErrorBody,
  GATEWAY_UPSTREAM_FAILED,
  QUESTION_UNANSWERABLE,
  serviceCause,
  upstreamFailureBody,
} from "@/lib/gatewayError.fixtures";
import { envelopedWithData } from "@/lib/languageAnalysis/fixtures";
import { LANGUAGE_RUN_KEY } from "@/lib/languageAnalysis/runStore";

const api = { getLinguisticFeatures: vi.fn(), queryDatasets: vi.fn() };
const push = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({
  current: {
    status: "authenticated",
    data: { user: { id: "user-a" } } as { user: { id?: string } },
  },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next-auth/react", () => ({ useSession: () => session.current }));
vi.mock("@/hooks/useApi", () => ({ useApi: () => api }));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlags: () => ({
    flags: { pinnedDatasetLanguage: true },
    datasetIds: { pinnedDatasetLanguage: "d-1" },
  }),
}));

import { LanguageRunProvider, useLanguageRun } from "../LanguageRunProvider";
import LanguageQuestionPage from "./page";

function RunProbe() {
  const { status, running, analysisReady } = useLanguageRun();
  return (
    <>
      <output aria-label="run state">{`${status} ${running}`}</output>
      <output aria-label="analysis ready">{String(analysisReady)}</output>
    </>
  );
}

const askAndStart = () => {
  render(
    <LanguageRunProvider>
      <RunProbe />
      <LanguageQuestionPage />
    </LanguageRunProvider>,
  );
  fireEvent.change(screen.getByPlaceholderText("Ask a question..."), {
    target: { value: "qwzx vbnm plok" },
  });
  fireEvent.keyDown(screen.getByPlaceholderText("Ask a question..."), {
    key: "Enter",
  });
  fireEvent.click(screen.getByRole("button", { name: /start analysis/i }));
};

const runState = () => screen.getByLabelText("run state").textContent;
const analysisReady = () => screen.getByLabelText("analysis ready").textContent;

describe("LanguageQuestionPage run", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    session.current = {
      status: "authenticated",
      data: { user: { id: "user-a" } },
    };
  });

  it("marks the run as running, then stores it for the signed-in user", async () => {
    let respond: (value: unknown) => void = () => {};
    api.getLinguisticFeatures.mockReturnValue(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    askAndStart();

    await vi.waitFor(() => expect(runState()).toBe("none true"));
    respond(envelopedWithData);

    await vi.waitFor(() =>
      expect(push).toHaveBeenCalledWith("/use-case/language/analysis"),
    );
    expect(runState()).toBe("run false");
    expect(analysisReady()).toBe("false");
    expect(JSON.parse(sessionStorage.getItem(LANGUAGE_RUN_KEY) ?? "")).toEqual({
      version: 1,
      principalId: "user-a",
      query: "qwzx vbnm plok",
      features: {
        termFrequency: true,
        sentimentProfile: true,
        collocations: true,
      },
      result: envelopedWithData,
    });
  });

  it("clears running and stores nothing when the request fails", async () => {
    api.getLinguisticFeatures.mockRejectedValue(
      gatewayErrorFromResponse(424, upstreamFailureBody(503)),
    );
    askAndStart();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /temporarily unavailable/,
    );
    expect(runState()).toBe("none false");
    expect(sessionStorage.getItem(LANGUAGE_RUN_KEY)).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /start analysis/i }),
    ).toBeEnabled();
    expect(screen.getByRole("button", { name: /back/i })).toBeEnabled();
    await vi.waitFor(() =>
      expect(
        screen.getByRole("button", { name: /start analysis/i }),
      ).toHaveFocus(),
    );
  });

  it("drops the earlier failure when the user asks a new question", async () => {
    api.getLinguisticFeatures.mockRejectedValue(
      gatewayErrorFromResponse(424, upstreamFailureBody(503)),
    );
    askAndStart();
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    fireEvent.change(screen.getByPlaceholderText("Ask a question..."), {
      target: { value: "plok qwzx" },
    });
    fireEvent.keyDown(screen.getByPlaceholderText("Ask a question..."), {
      key: "Enter",
    });

    expect(
      screen.getByRole("button", { name: /start analysis/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stores nothing and stays on the page when no principal is known", async () => {
    session.current = { status: "authenticated", data: { user: {} } };
    api.getLinguisticFeatures.mockResolvedValue(envelopedWithData);
    askAndStart();

    expect(await screen.findByText("Analysis failed.")).toBeInTheDocument();
    expect(sessionStorage.getItem(LANGUAGE_RUN_KEY)).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(runState()).toBe("none false");
  });

  it("offers no Start after a stored run until the page changes", async () => {
    api.getLinguisticFeatures.mockResolvedValue(envelopedWithData);
    askAndStart();

    await vi.waitFor(() =>
      expect(push).toHaveBeenCalledWith("/use-case/language/analysis"),
    );
    expect(
      screen.queryByRole("button", { name: /start analysis/i }),
    ).toBeNull();
  });

  it("does not move to Analysis when the user left the page during the run", async () => {
    let respond: (value: unknown) => void = () => {};
    api.getLinguisticFeatures.mockReturnValue(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    function LanguageArea({ showQuestion }: { showQuestion: boolean }) {
      return (
        <LanguageRunProvider>
          <RunProbe />
          {showQuestion && <LanguageQuestionPage />}
        </LanguageRunProvider>
      );
    }
    const view = render(<LanguageArea showQuestion />);
    fireEvent.change(screen.getByPlaceholderText("Ask a question..."), {
      target: { value: "qwzx vbnm plok" },
    });
    fireEvent.keyDown(screen.getByPlaceholderText("Ask a question..."), {
      key: "Enter",
    });
    fireEvent.click(screen.getByRole("button", { name: /start analysis/i }));
    await vi.waitFor(() => expect(runState()).toBe("none true"));

    view.rerender(<LanguageArea showQuestion={false} />);
    respond(envelopedWithData);

    await vi.waitFor(() => expect(runState()).toBe("run false"));
    expect(analysisReady()).toBe("true");
    expect(push).not.toHaveBeenCalled();
  });

  it("shows the working status instead of Back and Start while the analysis runs", async () => {
    api.getLinguisticFeatures.mockReturnValue(new Promise(() => {}));
    askAndStart();

    await vi.waitFor(() => expect(runState()).toBe("none true"));
    expect(
      screen.getByText("Finding passages for your question", {
        selector: "[role=status]",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /back/i })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /start analysis|analyzing/i }),
    ).toBeNull();
  });

  it("cannot start a second run while one is already running", () => {
    function EarlierRun() {
      const { startRun } = useLanguageRun();
      return (
        <button type="button" onClick={() => startRun()}>
          earlier run
        </button>
      );
    }
    render(
      <LanguageRunProvider>
        <EarlierRun />
        <LanguageQuestionPage />
      </LanguageRunProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "earlier run" }));
    fireEvent.change(screen.getByPlaceholderText("Ask a question..."), {
      target: { value: "qwzx vbnm plok" },
    });
    fireEvent.keyDown(screen.getByPlaceholderText("Ask a question..."), {
      key: "Enter",
    });

    expect(
      screen.queryByRole("button", { name: /start analysis/i }),
    ).toBeNull();
    expect(api.getLinguisticFeatures).not.toHaveBeenCalled();
  });
});

describe("LanguageQuestionPage failed analysis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the service's own message with no suggestion", async () => {
    const payload = JSON.stringify({
      code: 102,
      error: "validation error",
      message: [
        { Key: "question", Value: ["No valid RAG results were provided."] },
      ],
    });
    api.getLinguisticFeatures.mockRejectedValue(
      gatewayErrorFromResponse(
        424,
        upstreamFailureBody(400, "InDataExploration", payload),
      ),
    );
    askAndStart();

    expect(
      await screen.findByText("No valid RAG results were provided."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Try rephrasing/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Show error details" }),
    ).not.toBeInTheDocument();
  });

  it("shows the service's user message in the common error format, with its chain in the details", async () => {
    api.getLinguisticFeatures.mockRejectedValue(
      gatewayErrorFromResponse(
        424,
        commonErrorBody({ causes: [serviceCause()] }),
      ),
    );
    askAndStart();

    expect(await screen.findByText(QUESTION_UNANSWERABLE)).toBeInTheDocument();
    expect(screen.queryByText(/Try rephrasing it/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show error details" }));

    const dialog = screen.getByRole("dialog", { name: "Error details" });
    const [first, cause] = within(dialog).getAllByRole("listitem");
    expect(first).toContainElement(cause);
    expect(
      within(first).getByText(GATEWAY_UPSTREAM_FAILED),
    ).toBeInTheDocument();
    expect(within(first).getByText(CORRELATION_ID)).toBeInTheDocument();
    expect(within(cause).getByText(QUESTION_UNANSWERABLE)).toBeInTheDocument();
    expect(within(cause).getByText(CAUSE_CORRELATION_ID)).toBeInTheDocument();
  });

  it("shows the unavailable message for a service failure", async () => {
    api.getLinguisticFeatures.mockRejectedValue(
      gatewayErrorFromResponse(424, upstreamFailureBody(503)),
    );
    askAndStart();

    expect(
      await screen.findByText("The service is temporarily unavailable."),
    ).toBeInTheDocument();
    expect(screen.queryByText(CORRELATION_ID)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show error details" }));

    const dialog = screen.getByRole("dialog", { name: "Error details" });
    expect(
      within(dialog).getByText("The service is temporarily unavailable."),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(CORRELATION_ID)).toBeInTheDocument();
  });

  it("shows fixed copy, not the parser's text, when the answer is unreadable", async () => {
    api.getLinguisticFeatures.mockRejectedValue(
      new SyntaxError("Unexpected token '<', \"<html>\" is not valid JSON"),
    );
    askAndStart();

    expect(await screen.findByText("Analysis failed.")).toBeInTheDocument();
    expect(screen.queryByText(/Unexpected token/)).not.toBeInTheDocument();
  });

  it("keeps a message the UI wrote itself, such as a missing session token", async () => {
    api.getLinguisticFeatures.mockRejectedValue(
      new Error("No authentication token available"),
    );
    askAndStart();

    expect(
      await screen.findByText("No authentication token available"),
    ).toBeInTheDocument();
  });

  it("shows the generic copy and whole reference, not the Gateway text", async () => {
    api.getLinguisticFeatures.mockRejectedValue(
      gatewayErrorFromResponse(424, upstreamFailureBody(422)),
    );
    askAndStart();

    expect(
      await screen.findByText("Something went wrong."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show error details" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/underpinning service/)).not.toBeInTheDocument();
    expect(api.getLinguisticFeatures).toHaveBeenCalledWith({
      DatasetIds: ["d-1"],
      Query: "qwzx vbnm plok",
    });
  });
});
