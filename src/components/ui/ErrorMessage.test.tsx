import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ErrorMessage } from "./ErrorMessage";

const REFERENCE = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

describe("ErrorMessage", () => {
  it("shows the text and keeps the reference behind a button", () => {
    render(
      <ErrorMessage
        error={{ text: "Something went wrong.", reference: REFERENCE }}
      />,
    );

    expect(screen.getByText("Something went wrong.")).toBeInTheDocument();
    expect(screen.queryByText(REFERENCE, { exact: false })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Show reference" }),
    ).toBeInTheDocument();
  });

  it("replaces the button with the whole reference when pressed", async () => {
    render(
      <ErrorMessage
        error={{ text: "Something went wrong.", reference: REFERENCE }}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Show reference" }),
    );

    const revealed = screen.getByText(REFERENCE).parentElement;
    expect(revealed).toHaveTextContent(`Reference: ${REFERENCE}`);
    expect(revealed).toHaveFocus();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows only the text when there is no reference", () => {
    render(<ErrorMessage error={{ text: "No valid RAG results." }} />);

    expect(screen.getByText("No valid RAG results.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
