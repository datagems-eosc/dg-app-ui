import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AIMessageContent } from "../AIMessageContent";

describe("AIMessageContent", () => {
  const defaultProps = {
    content: "Hello world",
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should render message content", () => {
    render(<AIMessageContent {...defaultProps} />);

    expect(screen.getByText("Hello world")).toBeInTheDocument();
  });

  it("renders Markdown formatting in a regular chat response", () => {
    render(<AIMessageContent content="Try **filtering** the catalogue." />);

    expect(screen.getByText("filtering").tagName).toBe("STRONG");
  });
});
