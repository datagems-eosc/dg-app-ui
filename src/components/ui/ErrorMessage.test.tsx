import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ErrorMessage } from "./ErrorMessage";

const REFERENCE = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const SYSTEM_ERROR = {
  text: "Something went wrong.",
  reference: REFERENCE,
};
const PLATFORM_FAILED =
  "The request could not be completed because a platform service failed.";
const UNANSWERABLE = "The question cannot be answered from this dataset.";
const CAUSE_REFERENCE = "aaaaaaaa-0000-0000-0000-000000000000";
const CHAINED_ERROR = {
  text: UNANSWERABLE,
  chain: [
    { message: PLATFORM_FAILED, correlationId: REFERENCE },
    { message: UNANSWERABLE, correlationId: CAUSE_REFERENCE },
  ],
};

const openDetails = () =>
  userEvent.click(screen.getByRole("button", { name: "Show error details" }));

describe("ErrorMessage", () => {
  it("shows the text with a details button and keeps the reference out of the page", () => {
    render(<ErrorMessage error={SYSTEM_ERROR} />);

    expect(screen.getByText("Something went wrong.")).toBeInTheDocument();
    expect(screen.queryByText(REFERENCE, { exact: false })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Show error details" }),
    ).toBeInTheDocument();
  });

  it("opens a dialog with the message and the whole reference", async () => {
    render(<ErrorMessage error={SYSTEM_ERROR} />);

    await openDetails();

    const dialog = screen.getByRole("dialog", { name: "Error details" });
    expect(within(dialog).getByText("Something went wrong.")).toBeVisible();
    expect(within(dialog).getByText(REFERENCE)).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Show error details" }),
    ).toBeInTheDocument();
  });

  it("opens a dialog with each message of the chain and its reference, each cause nested under the one before", async () => {
    render(<ErrorMessage error={CHAINED_ERROR} />);

    await openDetails();

    const dialog = screen.getByRole("dialog", { name: "Error details" });
    const [first, cause] = within(dialog).getAllByRole("listitem");
    expect(first).toContainElement(cause);
    expect(within(first).getAllByText(PLATFORM_FAILED)).toHaveLength(1);
    expect(within(first).getAllByText(REFERENCE)).toHaveLength(1);
    expect(within(cause).getByText(UNANSWERABLE)).toBeVisible();
    expect(within(cause).getByText(CAUSE_REFERENCE)).toBeVisible();
    expect(within(cause).queryByText(PLATFORM_FAILED)).toBeNull();
  });

  it("shows no reference for a chain entry without a correlation ID", async () => {
    render(
      <ErrorMessage
        error={{
          text: UNANSWERABLE,
          chain: [{ message: PLATFORM_FAILED }, { message: UNANSWERABLE }],
        }}
      />,
    );

    await openDetails();

    const dialog = screen.getByRole("dialog", { name: "Error details" });
    expect(within(dialog).getByText(UNANSWERABLE)).toBeVisible();
    expect(within(dialog).queryByText(/Reference/)).toBeNull();
  });

  it("copies the message and the reference as text", async () => {
    const user = userEvent.setup();
    render(<ErrorMessage error={SYSTEM_ERROR} />);

    await user.click(
      screen.getByRole("button", { name: "Show error details" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Copy error details" }),
    );

    expect(await navigator.clipboard.readText()).toBe(
      `Something went wrong.\nReference: ${REFERENCE}`,
    );
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("copies the chain as an indented text tree", async () => {
    const user = userEvent.setup();
    render(
      <ErrorMessage
        error={{
          text: UNANSWERABLE,
          chain: [
            { message: PLATFORM_FAILED, correlationId: REFERENCE },
            { message: "Dataset search failed." },
            { message: UNANSWERABLE, correlationId: CAUSE_REFERENCE },
          ],
        }}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Show error details" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Copy error details" }),
    );

    expect(await navigator.clipboard.readText()).toBe(
      [
        PLATFORM_FAILED,
        `Reference: ${REFERENCE}`,
        "└─ Dataset search failed.",
        `   └─ ${UNANSWERABLE}`,
        `      Reference: ${CAUSE_REFERENCE}`,
      ].join("\n"),
    );
  });

  it("closes the dialog and returns focus to the details button", async () => {
    render(<ErrorMessage error={SYSTEM_ERROR} />);

    await openDetails();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Show error details" }),
    ).toHaveFocus();
  });

  it("closes the dialog on Escape and returns focus to the details button", async () => {
    render(<ErrorMessage error={CHAINED_ERROR} />);

    await openDetails();
    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Show error details" }),
    ).toHaveFocus();
  });

  it("does not reopen the details by itself after an error without details replaced the open one", async () => {
    const { rerender } = render(<ErrorMessage error={SYSTEM_ERROR} />);
    await openDetails();

    rerender(<ErrorMessage error={{ text: "No valid RAG results." }} />);
    rerender(<ErrorMessage error={CHAINED_ERROR} />);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows only the text when there is no reference and no chain", () => {
    render(<ErrorMessage error={{ text: "No valid RAG results." }} />);

    expect(screen.getByText("No valid RAG results.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers the reference of a single user message in the details", async () => {
    render(
      <ErrorMessage
        error={{
          text: PLATFORM_FAILED,
          chain: [{ message: PLATFORM_FAILED, correlationId: REFERENCE }],
        }}
      />,
    );

    expect(screen.queryByText(REFERENCE, { exact: false })).toBeNull();
    await openDetails();
    const dialog = screen.getByRole("dialog", { name: "Error details" });
    expect(dialog).toHaveTextContent(PLATFORM_FAILED);
    expect(dialog).toHaveTextContent(`Reference: ${REFERENCE}`);
  });

  it("shows only the text when the chain has a single message without a reference", () => {
    render(
      <ErrorMessage
        error={{ text: "Not found", chain: [{ message: "Not found" }] }}
      />,
    );

    expect(screen.queryByRole("button")).toBeNull();
  });
});
