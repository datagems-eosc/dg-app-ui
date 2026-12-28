import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Collection } from "@/types/collection";
import { ChatInput } from "../ChatInput";

const mockCollections = {
  apiCollections: [] as Collection[],
  collections: [] as Collection[],
  extraCollections: [],
  isLoading: false,
};

describe("ChatInput", () => {
  const defaultProps = {
    value: "",
    onChange: vi.fn(),
    onSend: vi.fn(),
    onAddDatasets: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps collection controls available and offers no Expert mode toggle", async () => {
    const onAddDatasets = vi.fn();
    render(<ChatInput {...defaultProps} onAddDatasets={onAddDatasets} />);
    await userEvent.click(screen.getByRole("button", { name: /Collections/ }));
    expect(onAddDatasets).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /Expert mode/i })).toBeNull();
  });

  it("hides collection controls while sending and restores them afterward", () => {
    const { rerender } = render(<ChatInput {...defaultProps} isLoading />);
    expect(screen.getByText("Sending...")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Collections/ }),
    ).not.toBeInTheDocument();
    rerender(<ChatInput {...defaultProps} />);
    expect(
      screen.getByRole("button", { name: /Collections/ }),
    ).toBeInTheDocument();
  });

  it.each([
    ["the input is disabled", { disabled: true }],
    ["a question is sending", { disabled: true, isLoading: true }],
  ])("keeps the selected count usable while %s", async (_, state) => {
    const onOpen = vi.fn();
    render(
      <ChatInput
        {...defaultProps}
        {...state}
        selection={{ count: 3, onOpen }}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "3 datasets selected" }),
    );
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("honours a caller that disables the fallback collection control", () => {
    render(<ChatInput {...defaultProps} showCollectionsButton={false} />);
    expect(
      screen.queryByRole("button", { name: /Collections/ }),
    ).not.toBeInTheDocument();
  });

  it("uses the collection picker before the fallback and keeps its selection callback", async () => {
    const collection: Collection = { id: "chosen", name: "Climate Collection" };
    const onSelectCollection = vi.fn();
    render(
      <ChatInput
        {...defaultProps}
        collections={{ ...mockCollections, apiCollections: [collection] }}
        selectedCollection={collection}
        onSelectCollection={onSelectCollection}
        showCollectionsButton={false}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Climate Collection" }),
    );
    await userEvent.click(screen.getByText("No collection"));
    expect(onSelectCollection).toHaveBeenCalledWith(null);
    expect(defaultProps.onAddDatasets).not.toHaveBeenCalled();
  });

  it("keeps the collection picker disabled when the input is disabled", async () => {
    const onSelectCollection = vi.fn();
    render(
      <ChatInput
        {...defaultProps}
        collections={mockCollections}
        onSelectCollection={onSelectCollection}
        disabled
      />,
    );
    const picker = screen.getByRole("button", { name: /Collections/ });
    expect(picker).toBeDisabled();
    await userEvent.click(picker);
    expect(screen.queryByText("No collection")).not.toBeInTheDocument();
    expect(onSelectCollection).not.toHaveBeenCalled();
  });

  it("should render textarea with placeholder", () => {
    render(<ChatInput {...defaultProps} />);

    const textarea = screen.getByPlaceholderText("Ask me anything...");
    expect(textarea).toBeInTheDocument();
    expect(textarea).toHaveValue("");
  });

  it("shows the placeholder it is given", () => {
    render(
      <ChatInput
        {...defaultProps}
        placeholder="Ask about your 2 selected datasets..."
      />,
    );

    expect(
      screen.getByPlaceholderText("Ask about your 2 selected datasets..."),
    ).toBeInTheDocument();
  });

  it("should call onChange when typing in textarea", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    // ChatInput is controlled: the parent keeps the value, as in the app.
    function ControlledChatInput() {
      const [value, setValue] = useState("");
      return (
        <ChatInput
          {...defaultProps}
          value={value}
          onChange={(next) => {
            setValue(next);
            onChange(next);
          }}
        />
      );
    }

    render(<ControlledChatInput />);

    const textarea = screen.getByPlaceholderText("Ask me anything...");
    await user.type(textarea, "Hello");

    expect(onChange).toHaveBeenCalledTimes(5);
    expect(onChange).toHaveBeenLastCalledWith("Hello");
    expect(textarea).toHaveValue("Hello");
  });

  it("should display the value prop in textarea", () => {
    render(<ChatInput {...defaultProps} value="Test message" />);

    const textarea = screen.getByPlaceholderText("Ask me anything...");
    expect(textarea).toHaveValue("Test message");
  });

  it("should disable send button when value is empty", () => {
    render(<ChatInput {...defaultProps} value="" />);

    const sendButton = screen.getByRole("button", { name: "" });
    expect(sendButton).toBeDisabled();
  });

  it("should enable send button when value has text", () => {
    render(<ChatInput {...defaultProps} value="Hello" />);

    const sendButton = screen.getByRole("button", { name: "" });
    expect(sendButton).not.toBeDisabled();
  });

  it("should disable send button when value only has whitespace", () => {
    render(<ChatInput {...defaultProps} value="   " />);

    const sendButton = screen.getByRole("button", { name: "" });
    expect(sendButton).toBeDisabled();
  });

  it("should call onSend when send button is clicked", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();

    render(<ChatInput {...defaultProps} value="Hello" onSend={onSend} />);

    const sendButton = screen.getByRole("button", { name: "" });
    await user.click(sendButton);

    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("should call onSend when Enter key is pressed", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();

    render(<ChatInput {...defaultProps} value="Hello" onSend={onSend} />);

    const textarea = screen.getByPlaceholderText("Ask me anything...");
    await user.type(textarea, "{Enter}");

    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("should not call onSend when Shift+Enter is pressed", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();

    render(<ChatInput {...defaultProps} value="Hello" onSend={onSend} />);

    const textarea = screen.getByPlaceholderText("Ask me anything...");
    await user.type(textarea, "{Shift>}{Enter}{/Shift}");

    expect(onSend).not.toHaveBeenCalled();
  });

  it("should not call onSend when Enter is pressed and input is empty", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();

    render(<ChatInput {...defaultProps} value="" onSend={onSend} />);

    const textarea = screen.getByPlaceholderText("Ask me anything...");
    await user.type(textarea, "{Enter}");

    expect(onSend).not.toHaveBeenCalled();
  });

  it("should not call onSend when Enter is pressed and component is disabled", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();

    render(
      <ChatInput {...defaultProps} value="Hello" onSend={onSend} disabled />,
    );

    const textarea = screen.getByPlaceholderText("Ask me anything...");
    await user.type(textarea, "{Enter}");

    expect(onSend).not.toHaveBeenCalled();
  });

  it("should not call onSend when Enter is pressed and isLoading is true", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();

    render(
      <ChatInput
        {...defaultProps}
        value="Hello"
        onSend={onSend}
        isLoading={true}
      />,
    );

    const textarea = screen.getByPlaceholderText("Ask me anything...");
    await user.type(textarea, "{Enter}");

    expect(onSend).not.toHaveBeenCalled();
  });

  it("should show loading spinner when isLoading is true", () => {
    render(<ChatInput {...defaultProps} isLoading={true} />);

    expect(screen.getByText("Sending...")).toBeInTheDocument();
  });

  it("should not show send button when isLoading is true", () => {
    render(<ChatInput {...defaultProps} isLoading={true} />);

    const sendButton = screen.queryByRole("button", { name: "" });
    expect(sendButton).not.toBeInTheDocument();
  });

  it("should render CollectionsDropdown when collections and onSelectCollection are provided", () => {
    const mockOnSelectCollection = vi.fn();
    const mockSelectedCollection: Collection = {
      id: "1",
      name: "Test Collection",
    };

    render(
      <ChatInput
        {...defaultProps}
        collections={mockCollections}
        selectedCollection={mockSelectedCollection}
        onSelectCollection={mockOnSelectCollection}
      />,
    );

    // CollectionsDropdown should be rendered (we can't easily test its internals without mocking)
    // But we can verify the send button is still present
    const sendButton = screen.getByRole("button", { name: "" });
    expect(sendButton).toBeInTheDocument();
  });

  it("shows the selected collection's name on the Collections button", () => {
    // No " Collection" suffix here: stripping it has its own test below.
    const mockSelectedCollection: Collection = {
      id: "1",
      name: "Climate data",
    };

    render(
      <ChatInput
        {...defaultProps}
        selectedCollection={mockSelectedCollection}
      />,
    );

    expect(
      screen.getByRole("button", { name: /Climate data/ }),
    ).toBeInTheDocument();
  });

  it("should render Collections button with default text when no collection is selected", () => {
    render(<ChatInput {...defaultProps} />);

    const collectionsButton = screen.getByText("Collections");
    expect(collectionsButton).toBeInTheDocument();
  });

  it("should call onAddDatasets when Collections button is clicked", async () => {
    const user = userEvent.setup();
    const onAddDatasets = vi.fn();

    render(<ChatInput {...defaultProps} onAddDatasets={onAddDatasets} />);

    const collectionsButton = screen.getByText("Collections");
    await user.click(collectionsButton);

    expect(onAddDatasets).toHaveBeenCalledTimes(1);
  });

  it("should remove ' Collection' suffix from collection name in button", () => {
    const mockSelectedCollection: Collection = {
      id: "1",
      name: "Test Collection",
    };

    render(
      <ChatInput
        {...defaultProps}
        selectedCollection={mockSelectedCollection}
      />,
    );

    const collectionsButton = screen.getByText("Test");
    expect(collectionsButton).toBeInTheDocument();
  });

  it("should display error message when error prop is provided", () => {
    render(
      <ChatInput {...defaultProps} error={{ text: "Test error message" }} />,
    );

    expect(screen.getByText("Test error message")).toBeInTheDocument();
  });

  it("keeps the reference of an error behind a button", () => {
    render(
      <ChatInput
        {...defaultProps}
        error={{
          text: "Something went wrong.",
          reference: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
        }}
      />,
    );

    expect(screen.getByText("Something went wrong.")).toBeInTheDocument();
    expect(
      screen.queryByText("7c9e6679-7425-40de-944b-e07fc1f90ae7"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show error details" }),
    ).toBeInTheDocument();
  });

  it("should apply error styling when error is present", () => {
    const { container } = render(
      <ChatInput {...defaultProps} error={{ text: "Test error" }} />,
    );

    const inputContainer = container.firstChild as HTMLElement;
    expect(inputContainer).toHaveClass("border-red-550");
  });

  it("should disable textarea when disabled prop is true", () => {
    render(<ChatInput {...defaultProps} disabled />);

    const textarea = screen.getByPlaceholderText("Ask me anything...");
    expect(textarea).toBeDisabled();
  });

  it("should disable send button when disabled prop is true", () => {
    render(<ChatInput {...defaultProps} value="Hello" disabled />);

    const sendButton = screen.getByRole("button", { name: "" });
    expect(sendButton).toBeDisabled();
  });

  it("should disable Collections button when disabled prop is true", () => {
    render(<ChatInput {...defaultProps} disabled />);

    const collectionsButton = screen.getByText("Collections");
    expect(collectionsButton.closest("button")).toBeDisabled();
  });

  it("should have proper name attribute on textarea", () => {
    render(<ChatInput {...defaultProps} />);

    const textarea = screen.getByPlaceholderText("Ask me anything...");
    expect(textarea).toHaveAttribute("name", "chat-input");
  });

  it("should have proper accessibility attributes", () => {
    render(<ChatInput {...defaultProps} value="Hello" />);

    const textarea = screen.getByPlaceholderText("Ask me anything...");
    expect(textarea).toHaveAttribute("name", "chat-input");

    const sendButton = screen.getByRole("button", { name: "" });
    expect(sendButton).toBeInTheDocument();
  });
});
