import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubLayout } from "./__testing__/layout";
import { FoldedText } from "./FoldedText";

afterEach(() => vi.restoreAllMocks());

// 300 px at 8 px a character: 37 characters a line.
const lines = (count: number) => "word ".repeat(Math.ceil((count * 37) / 5));

describe("FoldedText", () => {
  it("shows short text whole, without a toggle", () => {
    stubLayout({ width: 300 });
    render(<FoldedText text={lines(3)} lines={4} about="citation" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("does not fold when that would hide a single line", () => {
    stubLayout({ width: 300 });
    render(<FoldedText text={lines(5)} lines={4} about="citation" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("folds long text to its lines and expands and collapses it", () => {
    stubLayout({ width: 300 });
    const { container } = render(
      <FoldedText text={lines(10)} lines={4} about="citation" />,
    );
    const body = container.querySelector("[data-folded]") as HTMLElement;
    expect(body).toHaveAttribute("data-folded", "true");
    expect(body.style.maxHeight).toBe("96px");

    fireEvent.click(
      screen.getByRole("button", { name: "Show more of the citation" }),
    );
    expect(body).toHaveAttribute("data-folded", "false");
    expect(body.style.maxHeight).toBe("");
    const less = screen.getByRole("button", {
      name: "Show less of the citation",
    });
    expect(less).toHaveAttribute("aria-expanded", "true");
    expect(less).toHaveTextContent("Show less");
  });

  it.each([
    [359, "144px"],
    [360, "240px"],
  ])(
    "folds to fewer lines when narrower than the given width (%i px)",
    (width, maxHeight) => {
      stubLayout({ width });
      const { container } = render(
        <FoldedText
          text={"word ".repeat(400)}
          lines={10}
          narrow={{ below: 360, lines: 6 }}
          about="description"
        />,
      );
      const body = container.querySelector("[data-folded]") as HTMLElement;
      expect(body.style.maxHeight).toBe(maxHeight);
    },
  );

  it("does not fold narrow text that fits its narrow lines", () => {
    stubLayout({ width: 300 });
    render(
      <FoldedText
        text={lines(7)}
        lines={10}
        narrow={{ below: 360, lines: 6 }}
        about="description"
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("keeps links in the folded-away part out of the tab order until expanded", async () => {
    stubLayout({ width: 300 });
    // Each link sits on the line its text says; four 24 px lines stay shown.
    const lineOf: Record<string, number> = { early: 0, middle: 3, late: 8 };
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        const line =
          this.tagName === "A" ? (lineOf[this.textContent ?? ""] ?? 0) : 0;
        return { top: line * 24, bottom: line * 24 + 24 } as DOMRect;
      },
    );
    const text = `[early](https://a.org) ${lines(3)} [middle](https://b.org) ${lines(5)} [late](https://c.org)`;
    render(<FoldedText text={text} lines={4} about="description" markdown />);
    const user = userEvent.setup();

    await user.tab();
    expect(screen.getByRole("link", { name: /early/ })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("link", { name: /middle/ })).toHaveFocus();
    await user.tab();
    expect(
      screen.getByRole("button", { name: "Show more of the description" }),
    ).toHaveFocus();

    await user.keyboard("{Enter}");
    await user.tab({ shift: true });
    expect(screen.getByRole("link", { name: /late/ })).toHaveFocus();
  });
  it("keeps a link crossing the fold tabbable; one starting at the fold is not", async () => {
    stubLayout({ width: 300 });
    // Four 24 px lines stay shown (96 px): "crossing" spans 84-108 px and
    // "below" starts at 96 px, just under the cut.
    const box: Record<string, [number, number]> = {
      crossing: [84, 108],
      below: [96, 120],
    };
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        const [top, bottom] =
          this.tagName === "A"
            ? (box[this.textContent ?? ""] ?? [0, 24])
            : [0, 24];
        return { top, bottom } as DOMRect;
      },
    );
    const text = `${lines(3)} [crossing](https://a.org) [below](https://b.org) ${lines(5)}`;
    render(<FoldedText text={text} lines={4} about="description" markdown />);
    const user = userEvent.setup();

    await user.tab();
    expect(screen.getByRole("link", { name: /crossing/ })).toHaveFocus();
    await user.tab();
    expect(
      screen.getByRole("button", { name: "Show more of the description" }),
    ).toHaveFocus();
  });
});
