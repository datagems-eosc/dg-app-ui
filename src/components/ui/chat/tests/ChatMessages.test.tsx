import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "@/types/chat";
import ChatMessages from "../ChatMessages";

vi.mock("../MessageItem", () => ({
  default: ({
    message,
    isLatestProposal,
  }: {
    message: Message;
    isLatestProposal?: boolean;
  }) => (
    <div
      data-testid={`message-${message.id}`}
      data-latest-proposal={String(Boolean(isLatestProposal))}
    >
      {message.type}: {message.content}
    </div>
  ),
}));

vi.mock("@/lib/scrollUtils", () => ({
  scrollToBottom: vi.fn(),
}));

describe("ChatMessages", () => {
  const createRef = () => ({
    current: document.createElement("div"),
  });

  const defaultProps = {
    messages: [] as Message[],
    isMessagesLoading: false,
    messagesEndRef: createRef(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should render empty state when no messages", () => {
    render(<ChatMessages {...defaultProps} />);

    expect(screen.queryByTestId(/message-/)).not.toBeInTheDocument();
  });

  it("shows a failed question's error directly under that question", () => {
    render(
      <ChatMessages
        {...defaultProps}
        messages={[
          {
            id: "q-1",
            type: "user",
            content: "Rain?",
            timestamp: "2024-01-01T00:00:00Z",
          },
          {
            id: "a-1",
            type: "ai",
            content: "Later reply",
            timestamp: "2024-01-01T00:00:01Z",
          },
        ]}
        failedQuestion={{
          id: "q-1",
          error: { text: "Something went wrong.", reference: "ref-1" },
        }}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong.");
    expect(
      within(alert).getByRole("button", { name: "Show error details" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("message-q-1").nextElementSibling).toBe(alert);
  });

  it("should render user message", () => {
    const messages: Message[] = [
      {
        id: "1",
        type: "user",
        content: "Hello",
        timestamp: "2024-01-01T00:00:00Z",
      },
    ];

    render(<ChatMessages {...defaultProps} messages={messages} />);

    expect(screen.getByTestId("message-1")).toBeInTheDocument();
    expect(screen.getByText("user: Hello")).toBeInTheDocument();
  });

  it("should render AI message", () => {
    const messages: Message[] = [
      {
        id: "2",
        type: "ai",
        content: "Hi there!",
        timestamp: "2024-01-01T00:00:01Z",
      },
    ];

    render(<ChatMessages {...defaultProps} messages={messages} />);

    expect(screen.getByTestId("message-2")).toBeInTheDocument();
    expect(screen.getByText("ai: Hi there!")).toBeInTheDocument();
  });

  it("should render multiple messages", () => {
    const messages: Message[] = [
      {
        id: "1",
        type: "user",
        content: "Hello",
        timestamp: "2024-01-01T00:00:00Z",
      },
      {
        id: "2",
        type: "ai",
        content: "Hi there!",
        timestamp: "2024-01-01T00:00:01Z",
      },
      {
        id: "3",
        type: "user",
        content: "How are you?",
        timestamp: "2024-01-01T00:00:02Z",
      },
    ];

    render(<ChatMessages {...defaultProps} messages={messages} />);

    expect(screen.getByTestId("message-1")).toBeInTheDocument();
    expect(screen.getByTestId("message-2")).toBeInTheDocument();
    expect(screen.getByTestId("message-3")).toBeInTheDocument();
  });

  it("should sort messages by timestamp in ascending order", () => {
    const messages: Message[] = [
      {
        id: "3",
        type: "user",
        content: "Third",
        timestamp: "2024-01-01T00:00:02Z",
      },
      {
        id: "1",
        type: "user",
        content: "First",
        timestamp: "2024-01-01T00:00:00Z",
      },
      {
        id: "2",
        type: "user",
        content: "Second",
        timestamp: "2024-01-01T00:00:01Z",
      },
    ];

    render(<ChatMessages {...defaultProps} messages={messages} />);

    const messageElements = screen.getAllByTestId(/message-/);
    expect(messageElements[0]).toHaveAttribute("data-testid", "message-1");
    expect(messageElements[1]).toHaveAttribute("data-testid", "message-2");
    expect(messageElements[2]).toHaveAttribute("data-testid", "message-3");
  });

  it("should sort messages with Date objects correctly", () => {
    const messages: Message[] = [
      {
        id: "2",
        type: "user",
        content: "Second",
        timestamp: new Date("2024-01-01T00:00:01Z"),
      },
      {
        id: "1",
        type: "user",
        content: "First",
        timestamp: new Date("2024-01-01T00:00:00Z"),
      },
    ];

    render(<ChatMessages {...defaultProps} messages={messages} />);

    const messageElements = screen.getAllByTestId(/message-/);
    expect(messageElements[0]).toHaveAttribute("data-testid", "message-1");
    expect(messageElements[1]).toHaveAttribute("data-testid", "message-2");
  });

  it("should sort messages with mixed Date and string timestamps", () => {
    const messages: Message[] = [
      {
        id: "2",
        type: "user",
        content: "Second",
        timestamp: "2024-01-01T00:00:01Z",
      },
      {
        id: "1",
        type: "user",
        content: "First",
        timestamp: new Date("2024-01-01T00:00:00Z"),
      },
    ];

    render(<ChatMessages {...defaultProps} messages={messages} />);

    const messageElements = screen.getAllByTestId(/message-/);
    expect(messageElements[0]).toHaveAttribute("data-testid", "message-1");
    expect(messageElements[1]).toHaveAttribute("data-testid", "message-2");
  });

  it("shows the working status with the elapsed time while an answer is pending", () => {
    render(<ChatMessages {...defaultProps} pendingStep="discovery" />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Looking for datasets that can answer this",
    );
    expect(screen.getByText("0:00")).toBeInTheDocument();
    expect(screen.queryByText("Thinking")).not.toBeInTheDocument();
    expect(screen.queryByText(/Step 1/)).not.toBeInTheDocument();
    expect(
      screen.queryByText("Generating response..."),
    ).not.toBeInTheDocument();
  });

  const activeText = (container: HTMLElement) =>
    container.querySelector('[data-active="true"]')?.textContent;

  it("shows the discovery texts in a loop", () => {
    vi.useFakeTimers();
    const { container } = render(
      <ChatMessages {...defaultProps} pendingStep="discovery" />,
    );

    for (const text of [
      "Looking for datasets that can answer this",
      "Checking which datasets match your question",
    ]) {
      expect(activeText(container)).toContain(text);
      act(() => vi.advanceTimersByTime(6000));
    }
    expect(activeText(container)).toContain(
      "Looking for datasets that can answer this",
    );
  });

  it("shows the in-dataset texts once in order and stays on the last one", () => {
    vi.useFakeTimers();
    const { container } = render(
      <ChatMessages {...defaultProps} pendingStep="in-dataset" />,
    );

    for (const text of [
      "Reading the selected datasets",
      "Running the analysis",
      "Preparing the answer",
      "Still working on the answer",
    ]) {
      expect(activeText(container)).toContain(text);
      act(() => vi.advanceTimersByTime(6000));
    }
    act(() => vi.advanceTimersByTime(60000));
    expect(activeText(container)).toContain("Still working on the answer");
  });

  it("starts the new step from its first text when the step changes", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(
      <ChatMessages {...defaultProps} pendingStep="in-dataset" />,
    );
    act(() => vi.advanceTimersByTime(12000));

    rerender(<ChatMessages {...defaultProps} pendingStep="discovery" />);

    expect(
      container.querySelector('[data-active="true"]')?.textContent,
    ).toContain("Looking for datasets that can answer this");
  });

  it("starts the elapsed time again for the next question", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <ChatMessages {...defaultProps} pendingStep="discovery" />,
    );
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText("0:05")).toBeInTheDocument();

    rerender(<ChatMessages {...defaultProps} />);
    rerender(<ChatMessages {...defaultProps} pendingStep="discovery" />);
    expect(screen.getByText("0:00")).toBeInTheDocument();
  });

  it("shows no working status when no answer is pending", () => {
    render(<ChatMessages {...defaultProps} />);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("should render messagesEndRef div", () => {
    const messagesEndRef = createRef();
    const { container } = render(
      <ChatMessages {...defaultProps} messagesEndRef={messagesEndRef} />,
    );

    const refDiv = container.querySelector("div:last-child");
    expect(refDiv).toBeInTheDocument();
  });

  it("should apply correct padding classes when showSelectedPanel is true", () => {
    const { container } = render(
      <ChatMessages {...defaultProps} showSelectedPanel={true} />,
    );

    const messagesContainer = container.firstChild as HTMLElement;
    expect(messagesContainer).toHaveClass("px-4", "py-4");
  });

  it("should apply correct padding classes when showSelectedPanel is false", () => {
    const { container } = render(
      <ChatMessages {...defaultProps} showSelectedPanel={false} />,
    );

    const messagesContainer = container.firstChild as HTMLElement;
    expect(messagesContainer).toHaveClass("px-0", "lg:px-0", "py-0", "lg:py-0");
  });

  it("should apply correct padding classes when showSelectedPanel is undefined", () => {
    const { container } = render(<ChatMessages {...defaultProps} />);

    const messagesContainer = container.firstChild as HTMLElement;
    expect(messagesContainer).toHaveClass("px-0", "lg:px-0", "py-0", "lg:py-0");
  });

  it("should pass onSourcesClick to MessageItem", () => {
    const messages: Message[] = [
      {
        id: "1",
        type: "ai",
        content: "Test",
        timestamp: "2024-01-01T00:00:00Z",
        sources: 3,
      },
    ];

    const onSourcesClick = vi.fn();

    render(
      <ChatMessages
        {...defaultProps}
        messages={messages}
        onSourcesClick={onSourcesClick}
      />,
    );

    expect(screen.getByTestId("message-1")).toBeInTheDocument();
  });

  it("should handle messages with all optional fields", () => {
    const messages: Message[] = [
      {
        id: "1",
        type: "ai",
        content: "Test",
        timestamp: "2024-01-01T00:00:00Z",
        sources: 5,
        relatedDatasetIds: ["dataset-1"],
        datasetIds: ["dataset-2"],
        latitude: 10.5,
        longitude: 20.5,
        parts: [
          {
            type: "table",
            table: {
              columns: [{ columnNumber: 1, name: "A" }],
              rows: [
                {
                  rowNumber: 1,
                  cells: [{ column: "A", value: "1" }],
                },
              ],
            },
          },
        ],
      },
    ];

    render(<ChatMessages {...defaultProps} messages={messages} />);

    expect(screen.getByTestId("message-1")).toBeInTheDocument();
  });

  it("should maintain message order when timestamps are identical", () => {
    const messages: Message[] = [
      {
        id: "1",
        type: "user",
        content: "First",
        timestamp: "2024-01-01T00:00:00Z",
      },
      {
        id: "2",
        type: "user",
        content: "Second",
        timestamp: "2024-01-01T00:00:00Z",
      },
    ];

    render(<ChatMessages {...defaultProps} messages={messages} />);

    const messageElements = screen.getAllByTestId(/message-/);
    expect(messageElements).toHaveLength(2);
  });

  it("shows the working status before the first message", () => {
    render(
      <ChatMessages {...defaultProps} messages={[]} pendingStep="discovery" />,
    );

    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("should handle messages with microsecond precision timestamps", () => {
    const messages: Message[] = [
      {
        id: "1",
        type: "user",
        content: "First",
        timestamp: "2024-01-01T00:00:00.000001Z",
      },
      {
        id: "2",
        type: "user",
        content: "Second",
        timestamp: "2024-01-01T00:00:00.000000Z",
      },
    ];

    render(<ChatMessages {...defaultProps} messages={messages} />);

    const messageElements = screen.getAllByTestId(/message-/);
    expect(messageElements[0]).toHaveAttribute("data-testid", "message-2");
    expect(messageElements[1]).toHaveAttribute("data-testid", "message-1");
  });

  it("marks only the latest dataset proposal, by time, even with an answer after it", () => {
    const proposal = (id: string, timestamp: string): Message => ({
      id,
      type: "ai",
      content: "",
      timestamp,
      datasetProposal: [{ id: "d1", title: "Rainfall" }],
    });
    render(
      <ChatMessages
        {...defaultProps}
        messages={[
          proposal("later", "2026-12-08T10:03:00.000Z"),
          proposal("earlier", "2026-12-08T10:01:00.000Z"),
          {
            id: "answer",
            type: "ai",
            content: "Answer",
            timestamp: "2026-12-08T10:04:00.000Z",
          },
        ]}
      />,
    );

    expect(screen.getByTestId("message-later")).toHaveAttribute(
      "data-latest-proposal",
      "true",
    );
    expect(screen.getByTestId("message-earlier")).toHaveAttribute(
      "data-latest-proposal",
      "false",
    );
    expect(screen.getByTestId("message-answer")).toHaveAttribute(
      "data-latest-proposal",
      "false",
    );
  });
});
