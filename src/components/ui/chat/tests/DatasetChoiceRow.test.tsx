import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import DatasetChoiceRow from "../DatasetChoiceRow";

const headline =
  "Dataset on Airbnb pricing and key influencers across major European cities";
const LINE = 20;

function layOutTwoLinesOf(chars: number) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      const value = this.getAttribute("data-measure-text") ?? "";
      return value.length > chars ? LINE * 3 : LINE * 2;
    },
  );
  const realStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
    const style = realStyle(element);
    Object.defineProperty(style, "lineHeight", { value: `${LINE}px` });
    return style;
  });
}

async function hoverAndWait(text: string) {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.hover(screen.getByText(text));
  await act(() => vi.advanceTimersByTimeAsync(1000));
  vi.useRealTimers();
}

describe("DatasetChoiceRow", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is a checkbox named by the dataset and described by its headline", () => {
    render(
      <DatasetChoiceRow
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
  });

  it("shows a cut headline whole in the app tooltip on hover, not a native title", async () => {
    layOutTwoLinesOf(40);
    const user = userEvent.setup();
    const { container } = render(
      <DatasetChoiceRow
        name="Airbnb Prices in European Cities"
        headline={headline}
        checked
        onToggle={vi.fn()}
      />,
    );

    await user.hover(screen.getByText("Airbnb Prices in European Cities"));

    expect(
      await screen.findByText(headline, { selector: "div" }),
    ).toBeInTheDocument();
    expect(container.querySelector("[title]")).toBeNull();
  });

  it("shows the cut headline tooltip while the checkbox has keyboard focus", async () => {
    layOutTwoLinesOf(40);
    const user = userEvent.setup();
    render(
      <DatasetChoiceRow
        name="Airbnb Prices in European Cities"
        headline={headline}
        checked
        onToggle={vi.fn()}
      />,
    );

    await user.tab();

    expect(
      await screen.findByText(headline, { selector: "div" }),
    ).toBeInTheDocument();
  });

  it("cuts a headline over 2 lines without punctuation before the ellipsis", () => {
    layOutTwoLinesOf(31);
    const long =
      "Hourly temperature, humidity, precipitation and wind observations";

    render(
      <DatasetChoiceRow
        name="Basel weather"
        headline={long}
        checked
        onToggle={vi.fn()}
      />,
    );

    expect(
      screen.getByText("Hourly temperature, humidity…"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Basel weather" }),
    ).toHaveAccessibleDescription(long);
  });

  it("shows an unticked dataset as not checked", () => {
    render(
      <DatasetChoiceRow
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
      <DatasetChoiceRow name="Wind" checked onToggle={vi.fn()} />,
    );

    const checkbox = screen.getByRole("checkbox", { name: "Wind" });
    expect(checkbox).toHaveAccessibleDescription("");
    expect(container.querySelector("[title]")).toBeNull();
  });

  it.each([
    ["there is no headline", undefined],
    ["the headline fits in 2 lines", "Hourly observations"],
  ])("shows no tooltip on hover when %s", async (_, shortHeadline) => {
    layOutTwoLinesOf(40);
    render(
      <DatasetChoiceRow
        name="Wind"
        headline={shortHeadline}
        checked
        onToggle={vi.fn()}
      />,
    );

    await hoverAndWait("Wind");

    expect(document.body.querySelector(".fixed")).toBeNull();
  });

  it("toggles once when the name, the headline or the box is chosen", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(
      <DatasetChoiceRow
        name="Basel weather"
        headline="Hourly observations"
        checked
        onToggle={onToggle}
      />,
    );

    await user.click(screen.getByText("Basel weather"));
    expect(onToggle).toHaveBeenCalledTimes(1);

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
      <DatasetChoiceRow name="Wind" checked={false} onToggle={onToggle} />,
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
      <DatasetChoiceRow name="Wind" checked disabled onToggle={onToggle} />,
    );

    expect(screen.getByRole("checkbox", { name: "Wind" })).toBeDisabled();
    await user.click(screen.getByText("Wind"));
    const box = screen.getByRole("checkbox").nextElementSibling as HTMLElement;
    fireEvent.click(box);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it.each([
    ["an enabled", false],
    ["a disabled", true],
  ])("keeps the name and headline type styles on %s row", (_, disabled) => {
    render(
      <DatasetChoiceRow
        name="Wind"
        headline="Hourly wind speed"
        checked={false}
        disabled={disabled}
        onToggle={vi.fn()}
      />,
    );

    expect(screen.getByText("Wind")).toHaveClass("text-body-16-semibold");
    expect(screen.getByText("Hourly wind speed")).toHaveClass(
      "text-body-14-regular",
    );
  });

  it("greys the text of a disabled row without fading the checkbox twice", () => {
    render(
      <DatasetChoiceRow
        name="Wind"
        headline="Hourly wind speed"
        checked
        disabled
        onToggle={vi.fn()}
      />,
    );

    const row = screen.getByText("Wind").closest("label") as HTMLElement;
    expect(row.className).not.toMatch(/opacity/);
    expect(screen.getByText("Wind")).toHaveClass("text-gray-400");
    expect(screen.getByText("Hourly wind speed")).toHaveClass("text-gray-400");
  });
});
