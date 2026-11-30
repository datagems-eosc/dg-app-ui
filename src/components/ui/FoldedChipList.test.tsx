import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubLayout } from "./__testing__/layout";
import { FoldedChipList } from "./FoldedChipList";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const chipTexts = (list: HTMLElement) =>
  within(list)
    .queryAllByRole("listitem")
    .map((item) => item.textContent)
    .filter((text) => !/more$|^Show less$/.test(text ?? ""));

describe("FoldedChipList", () => {
  it("renders nothing for an empty list", () => {
    const { container } = render(
      <FoldedChipList items={[]} label="Keywords" />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("shows every chip when they fit in two lines", () => {
    stubLayout({ width: 300 });
    render(<FoldedChipList items={["algebra", "climate"]} label="Keywords" />);
    const list = screen.getByRole("list", { name: "Keywords" });
    expect(chipTexts(list)).toEqual(["algebra", "climate"]);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("folds many chips to two lines with +N more, and expands and collapses", () => {
    // 10 characters = 96 px per chip: three chips a line in 300 px.
    stubLayout({ width: 300 });
    const items = Array.from(
      { length: 12 },
      (_, i) => `keyword-${String(i).padStart(2, "0")}`,
    );
    render(<FoldedChipList items={items} label="Keywords" />);
    const list = screen.getByRole("list", { name: "Keywords" });
    // Line two keeps two chips and "+N more".
    expect(chipTexts(list)).toEqual(items.slice(0, 5));
    const more = screen.getByRole("button", { name: "+7 more keywords" });
    expect(more).toHaveTextContent("+7 more");
    expect(more).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(more);
    expect(chipTexts(list)).toEqual(items);
    const less = screen.getByRole("button", { name: "Show less, keywords" });
    expect(less).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(less);
    expect(chipTexts(list)).toEqual(items.slice(0, 5));
  });

  it("never moves +N more to a third line, putting it alone on line two", () => {
    // Each chip fills a 200 px line; "+2 more" cannot follow the second one.
    stubLayout({ width: 200 });
    const items = ["a".repeat(30), "b".repeat(30), "c".repeat(30)];
    render(<FoldedChipList items={items} label="Keywords" />);
    const list = screen.getByRole("list", { name: "Keywords" });
    expect(chipTexts(list)).toEqual(items.slice(0, 1));
    expect(
      screen.getByRole("button", { name: "+2 more keywords" }),
    ).toBeInTheDocument();
  });

  it("keeps a single very long chip whole as one truncated line with its full text", () => {
    stubLayout({ width: 120 });
    const long =
      "a very specific interdisciplinary keyword phrase that never ends";
    render(<FoldedChipList items={[long]} label="Keywords" />);
    const list = screen.getByRole("list", { name: "Keywords" });
    expect(chipTexts(list)).toEqual([long]);
    expect(
      screen.queryByRole("button", { name: /more/ }),
    ).not.toBeInTheDocument();
  });

  it("keeps measuring a cut chip after it gains its tooltip", () => {
    const observed: { node: Element; run: () => void }[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private run: () => void) {}
        observe(node: Element) {
          observed.push({ node, run: this.run });
        }
        disconnect() {}
      },
    );
    vi.useFakeTimers();
    stubLayout({ width: 120 });
    const long = "a keyword phrase much longer than the row";
    render(<FoldedChipList items={[long]} label="Keywords" />);
    const text = within(
      screen.getByRole("list", { name: "Keywords" }),
    ).getByText(long);
    const watched = observed.find(({ node }) => node === text);
    expect(watched?.node.isConnected).toBe(true);

    // The row grows: the chip is no longer cut, so hovering shows nothing.
    stubLayout({ width: 1000 });
    act(() => watched?.run());
    fireEvent.mouseEnter(text);
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getAllByText(long)).toHaveLength(1);
  });

  it.each([
    // 96.9 + 6 + 96.9 = 199.8 px of chips.
    [199.6, 200, true],
    [199.8, 200, false],
  ])(
    "folds by the container's fractional width (%s px, rounded to %s)",
    (container, rounded, folds) => {
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(
        rounded,
      );
      vi.spyOn(
        HTMLElement.prototype,
        "getBoundingClientRect",
      ).mockImplementation(function (this: HTMLElement) {
        const width = this.classList.contains("invisible")
          ? container
          : this.classList.contains("shrink-0") &&
              this.tagName === "SPAN" &&
              !this.classList.contains("border")
            ? 96.9
            : 40;
        return { width } as DOMRect;
      });
      render(
        <FoldedChipList
          items={["alpha", "bravo"]}
          label="Keywords"
          lines={1}
        />,
      );
      const list = screen.getByRole("list", { name: "Keywords" });
      expect(chipTexts(list)).toEqual(folds ? ["alpha"] : ["alpha", "bravo"]);
      expect(
        screen.queryByRole("button", { name: "+1 more keywords" }) !== null,
      ).toBe(folds);
    },
  );

  it("drops blank and repeated items", () => {
    stubLayout();
    render(
      <FoldedChipList
        items={["EU", " ", "eu", "Greece"]}
        label="Collections"
      />,
    );
    expect(
      chipTexts(screen.getByRole("list", { name: "Collections" })),
    ).toEqual(["EU", "Greece"]);
  });
});
