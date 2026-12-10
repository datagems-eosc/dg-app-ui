import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ErrorMessage } from "./ErrorMessage";

const REFERENCE = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const SYSTEM_ERROR = {
  text: "Something went wrong.",
  reference: REFERENCE,
};
const CHAINED_ERROR = {
  text: "The question cannot be answered from this dataset.",
  chain: [
    "The request could not be completed because a platform service failed.",
    "The question cannot be answered from this dataset.",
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

  it("opens a dialog with every message of the chain, in order", async () => {
    render(<ErrorMessage error={CHAINED_ERROR} />);

    await openDetails();

    const dialog = screen.getByRole("dialog", { name: "Error details" });
    expect(
      within(dialog)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(CHAINED_ERROR.chain);
    expect(within(dialog).queryByText(/Reference/)).toBeNull();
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

  it("closes the dialog on Escape", async () => {
    render(<ErrorMessage error={CHAINED_ERROR} />);

    await openDetails();
    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows only the text when there is no reference and no chain", () => {
    render(<ErrorMessage error={{ text: "No valid RAG results." }} />);

    expect(screen.getByText("No valid RAG results.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows only the text when the chain has a single message", () => {
    render(
      <ErrorMessage error={{ text: "Not found", chain: ["Not found"] }} />,
    );

    expect(screen.queryByRole("button")).toBeNull();
  });
});
