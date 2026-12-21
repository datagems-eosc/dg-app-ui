import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import DatasetChoiceRow from "../DatasetChoiceRow";

const headline =
  "Dataset on Airbnb pricing and key influencers across major European cities";

describe("DatasetChoiceRow", () => {
  it("is a checkbox named by the dataset and described by its headline", () => {
    render(
      <DatasetChoiceRow
        id="d1"
        name="Airbnb Prices in European Cities"
        headline={headline}
        checked
        onToggle={vi.fn()}
      />,
    );

    const checkbox = screen.getByRole("checkbox", {
      name: "Airbnb Prices in European Cities",
    });
    expect(checkbox).toBeChecked();
    expect(checkbox).toHaveAccessibleDescription(headline);
    expect(checkbox.closest("label")).toHaveAttribute("title", headline);
  });

  it("shows an unticked dataset as not checked", () => {
    render(
      <DatasetChoiceRow
        id="d1"
        name="Wikipedia Subset"
        headline="Wikipedia subset linked to EncycNet corpus"
        checked={false}
        onToggle={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("checkbox", { name: "Wikipedia Subset" }),
    ).not.toBeChecked();
  });

  it("shows the name alone when there is no headline", () => {
    const { container } = render(
      <DatasetChoiceRow id="d1" name="Wind" checked onToggle={vi.fn()} />,
    );

    const checkbox = screen.getByRole("checkbox", { name: "Wind" });
    expect(checkbox).not.toHaveAttribute("aria-describedby");
    expect(container.querySelector("[title]")).toBeNull();
  });

  it("toggles once when the name, the headline or the box is chosen", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(
      <DatasetChoiceRow
        id="d1"
        name="Basel weather"
        headline="Hourly observations"
        checked
        onToggle={onToggle}
      />,
    );

    await user.click(screen.getByText("Basel weather"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenLastCalledWith("d1");

    await user.click(screen.getByText("Hourly observations"));
    expect(onToggle).toHaveBeenCalledTimes(2);

    const box = screen.getByRole("checkbox").nextElementSibling as HTMLElement;
    fireEvent.click(box);
    expect(onToggle).toHaveBeenCalledTimes(3);
  });

  it("toggles with Space on the focused checkbox and keeps focus", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(
      <DatasetChoiceRow
        id="d1"
        name="Wind"
        checked={false}
        onToggle={onToggle}
      />,
    );

    await user.tab();
    const checkbox = screen.getByRole("checkbox", { name: "Wind" });
    expect(checkbox).toHaveFocus();
    await user.keyboard(" ");

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(checkbox).toHaveFocus();
  });

  it("does nothing while disabled", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(
      <DatasetChoiceRow
        id="d1"
        name="Wind"
        checked
        disabled
        onToggle={onToggle}
      />,
    );

    expect(screen.getByRole("checkbox", { name: "Wind" })).toBeDisabled();
    await user.click(screen.getByText("Wind"));
    const box = screen.getByRole("checkbox").nextElementSibling as HTMLElement;
    fireEvent.click(box);
    expect(onToggle).not.toHaveBeenCalled();
  });
});
