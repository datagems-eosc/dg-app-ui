import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Message, TableData, TablePart } from "@/types/chat";
import { AIMessage } from "../AIMessage";

const flags = vi.hoisted(() => ({
  datasetRecommendation: true,
  questionRecommendation: true,
}));

vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: (id: keyof typeof flags) => flags[id] ?? false,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@ui/chat/AIMessageHeader", () => ({
  AIMessageHeader: () => <div data-testid="ai-message-header">Header</div>,
}));

vi.mock("@ui/chat/TemperatureMap", () => ({
  TemperatureMap: ({ tableData }: { tableData?: TableData }) => (
    <div data-testid="temperature-map">
      {tableData?.columns.map(({ name }) => name).join()}
    </div>
  ),
}));

vi.mock("@ui/chat/AIMessageContent", () => ({
  AIMessageContent: ({ content }: { content: string }) => (
    <div data-testid="ai-message-content">{content}</div>
  ),
}));

const cityTable: TablePart = {
  type: "table",
  table: {
    columns: [{ columnNumber: 1, name: "city" }],
    rows: [{ rowNumber: 1, cells: [{ column: "city", value: "Athens" }] }],
  },
};
const SQL_WITH_LOCATION =
  "SELECT 1 FROM t WHERE (ROUND(CAST(t.latitude AS DECIMAL), 1), ROUND(CAST(t.longitude AS DECIMAL), 1)) IN ((38.0, 23.7))";

describe("AIMessage", () => {
  const defaultMessage: Message = {
    id: "1",
    type: "ai",
    content: "Test content",
    timestamp: new Date().toISOString(),
    latitude: 10,
    longitude: 20,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should render header, temperature map and content", () => {
    render(<AIMessage message={defaultMessage} />);

    expect(screen.getByTestId("ai-message-header")).toBeInTheDocument();
    expect(screen.getByTestId("temperature-map")).toBeInTheDocument();
    expect(screen.getByTestId("ai-message-content")).toHaveTextContent(
      "Test content",
    );
  });

  it("should render message content correctly", () => {
    const message: Message = {
      ...defaultMessage,
      content: "Custom message content",
    };

    render(<AIMessage message={message} />);

    expect(screen.getByText("Custom message content")).toBeInTheDocument();
  });

  it("shows a returned table in the answer data panel, not in the text", () => {
    const messageWithTable: Message = {
      ...defaultMessage,
      parts: [
        {
          type: "table",
          table: {
            columns: [
              { columnNumber: 1, name: "city" },
              { columnNumber: 2, name: "population" },
            ],
            rows: [
              {
                rowNumber: 1,
                cells: [
                  { column: "city", value: "Athens" },
                  { column: "population", value: 643452 },
                ],
              },
            ],
          },
        },
      ],
    };

    render(<AIMessage message={messageWithTable} />);

    expect(screen.getByRole("tab", { name: "Table" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // The narrow thousands space reads as a plain space after normalisation.
    expect(screen.getByText("643 452")).toBeInTheDocument();
  });

  it("shows no empty text block when the data panel is the whole answer", () => {
    render(
      <AIMessage
        message={{
          ...defaultMessage,
          content: "",
          parts: [cityTable],
        }}
      />,
    );

    expect(screen.queryByTestId("ai-message-content")).toBeNull();
    expect(
      screen.getByRole("tablist", { name: "Show as" }),
    ).toBeInTheDocument();
  });

  it("shows the query location map instead of the heat map when the SQL names one place", () => {
    render(
      <AIMessage
        message={{
          ...defaultMessage,
          parts: [cityTable, { ...cityTable, sqlQuery: SQL_WITH_LOCATION }],
        }}
      />,
    );
    expect(screen.queryByTestId("temperature-map")).toBeNull();
    expect(screen.getByText("Query location")).toBeInTheDocument();
  });

  it("gives the heat map the first of the answer's tables", () => {
    render(
      <AIMessage
        message={{
          ...defaultMessage,
          parts: [
            { type: "markdown", markdown: "Two tables" },
            cityTable,
            {
              type: "table",
              table: {
                columns: [{ columnNumber: 1, name: "station" }],
                rows: [],
              },
            },
          ],
        }}
      />,
    );

    expect(screen.getByTestId("temperature-map")).toHaveTextContent(/^city$/);
  });

  it("notes a missing part of the answer", () => {
    render(
      <AIMessage
        message={{
          ...defaultMessage,
          content: "",
          parts: [{ type: "markdown", markdown: "What worked" }],
          hasMissingPart: true,
        }}
      />,
    );

    expect(screen.getByText("What worked")).toBeVisible();
    expect(
      screen.getByText("Part of this answer couldn't be loaded."),
    ).toBeVisible();
  });

  it("passes the error of a partial answer to its note", () => {
    render(
      <AIMessage
        message={{
          ...defaultMessage,
          content: "",
          parts: [{ type: "markdown", markdown: "What worked" }],
          hasMissingPart: true,
          error: { text: "No data for July." },
        }}
      />,
    );

    expect(screen.getAllByText("No data for July.")).toHaveLength(1);
  });

  it("shows the error of a failed answer as plain text in place of its content", () => {
    const text = "No **data** for July.";
    render(
      <AIMessage
        message={{
          ...defaultMessage,
          error: { text, chain: [{ message: text, correlationId: "ref-1" }] },
        }}
      />,
    );

    expect(screen.getByText(text)).toBeVisible();
    expect(screen.queryByTestId("ai-message-content")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Show error details" }),
    ).toBeVisible();
  });

  it("shows Sources in a row under the answer", () => {
    render(<AIMessage message={{ ...defaultMessage, sources: 3 }} />);

    const sources = screen.getByRole("button", { name: "3 Sources" });
    const content = screen.getByTestId("ai-message-content");
    expect(
      content.compareDocumentPosition(sources) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("opens the sources from the row under the answer", async () => {
    const user = userEvent.setup();
    const onSourcesClick = vi.fn();
    render(
      <AIMessage
        message={{ ...defaultMessage, sources: 2 }}
        onSourcesClick={onSourcesClick}
      />,
    );

    await user.click(screen.getByRole("button", { name: "2 Sources" }));

    expect(onSourcesClick).toHaveBeenCalledTimes(1);
  });

  it("shows no Sources row on a dataset proposal", () => {
    render(
      <AIMessage
        message={{
          ...defaultMessage,
          sources: 2,
          datasetProposal: [
            { id: "d1", title: "Rainfall" },
            { id: "d2", title: "Stations" },
          ],
        }}
      />,
    );

    expect(
      screen.getByRole("checkbox", { name: "Rainfall" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /sources?$/i }),
    ).not.toBeInTheDocument();
  });

  describe("dataset proposal follows the chat selection", () => {
    const proposal: Message = {
      ...defaultMessage,
      datasetProposal: [
        { id: "d1", title: "Rainfall" },
        { id: "d2", title: "Stations" },
      ],
    };

    afterEach(() => {
      flags.datasetRecommendation = true;
    });

    it("disables the proposal button when nothing is selected", () => {
      render(<AIMessage message={proposal} selectedDatasetIds={[]} />);

      expect(
        screen.getByRole("button", { name: "Answer from selected datasets" }),
      ).toBeDisabled();
    });

    it("offers to answer from the selection otherwise", () => {
      render(<AIMessage message={proposal} selectedDatasetIds={["d1"]} />);

      expect(
        screen.getByRole("button", {
          name: "Answer from the selected dataset",
        }),
      ).toBeEnabled();
    });

    it("unticks a proposed dataset the user removed from the selection", () => {
      render(<AIMessage message={proposal} selectedDatasetIds={["d1"]} />);

      expect(screen.getByRole("checkbox", { name: "Rainfall" })).toBeChecked();
      expect(
        screen.getByRole("checkbox", { name: "Stations" }),
      ).not.toBeChecked();
    });

    it("toggles a dataset from its row", async () => {
      const onToggle = vi.fn();
      render(
        <AIMessage
          message={proposal}
          selectedDatasetIds={["d1"]}
          onDatasetProposalToggle={onToggle}
        />,
      );

      await userEvent.click(screen.getByText("Stations"));

      expect(onToggle).toHaveBeenCalledWith("d2", "Stations");
    });

    it("shows a proposed dataset's headline under its name", () => {
      render(
        <AIMessage
          message={{
            ...proposal,
            datasetProposal: [
              {
                id: "d1",
                title: "Rainfall",
                headline: "Daily rainfall totals",
              },
            ],
          }}
          selectedDatasetIds={["d1"]}
        />,
      );

      expect(
        screen.getByRole("checkbox", { name: "Rainfall" }),
      ).toHaveAccessibleDescription("Daily rainfall totals");
    });

    it("shows no button on an earlier proposal, only the rows", () => {
      render(
        <AIMessage
          message={proposal}
          selectedDatasetIds={["d1"]}
          isLatestProposal={false}
        />,
      );

      expect(screen.queryByRole("button", { name: /^Answer from/ })).toBeNull();
      expect(screen.getByRole("checkbox", { name: "Rainfall" })).toBeEnabled();
    });

    it("disables the proposal button and rows while a request is pending", () => {
      render(
        <AIMessage
          message={proposal}
          selectedDatasetIds={["d1"]}
          isRequestPending
        />,
      );

      expect(
        screen.getByRole("button", {
          name: "Answer from the selected dataset",
        }),
      ).toBeDisabled();
      expect(screen.getByRole("checkbox", { name: "Rainfall" })).toBeDisabled();
    });

    it("renders no proposal button with the flag off", () => {
      flags.datasetRecommendation = false;
      render(<AIMessage message={proposal} selectedDatasetIds={[]} />);

      expect(screen.queryByRole("button", { name: /^Answer from/ })).toBeNull();
    });
  });

  it("places the suggestions after the Sources row", () => {
    render(
      <AIMessage
        isLastAIMessage
        message={{
          ...defaultMessage,
          sources: 1,
          recommendations: ["Monthly rainfall"],
        }}
      />,
    );

    const sources = screen.getByRole("button", { name: "1 Source" });
    const suggestion = screen.getByRole("button", {
      name: /monthly rainfall/i,
    });
    expect(
      sources.compareDocumentPosition(suggestion) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("should render temperature map for messages with coordinates", () => {
    render(<AIMessage message={defaultMessage} />);

    expect(screen.getByTestId("temperature-map")).toBeInTheDocument();
  });
});
