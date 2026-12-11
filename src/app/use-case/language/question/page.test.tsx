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

const api = { getLinguisticFeatures: vi.fn(), queryDatasets: vi.fn() };

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/hooks/useApi", () => ({ useApi: () => api }));
vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlags: () => ({
    flags: { pinnedDatasetLanguage: true },
    datasetIds: { pinnedDatasetLanguage: "d-1" },
  }),
}));

import LanguageQuestionPage from "./page";

const askAndStart = () => {
  render(<LanguageQuestionPage />);
  fireEvent.change(screen.getByPlaceholderText("Ask a question..."), {
    target: { value: "qwzx vbnm plok" },
  });
  fireEvent.keyDown(screen.getByPlaceholderText("Ask a question..."), {
    key: "Enter",
  });
  fireEvent.click(screen.getByRole("button", { name: /start analysis/i }));
};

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
