import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubLayout } from "./__testing__/layout";
import { FoldedNameList } from "./FoldedNameList";

afterEach(() => vi.restoreAllMocks());

/** The measuring copy is hidden from people and from these queries. */
const seen = { ignore: "[aria-hidden='true']" };
const EVERY_WIDTH_TIMEOUT_MS = 30_000;

const countries = [
  "Greece",
  "Portugal",
  "Poland",
  "Germany",
  "France",
  "United States",
  "United Kingdom",
  "Spain",
  "Italy",
  "Netherlands",
  "Sweden",
  "Finland",
  "Czechia",
];

describe("FoldedNameList", () => {
  it("renders nothing without names", () => {
    const { container } = render(
      <FoldedNameList items={[]} about="countries" />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("joins names that fit with commas, with no toggle", () => {
    stubLayout({ width: 300 });
    render(<FoldedNameList items={["English", "Greek"]} about="languages" />);
    expect(screen.getByText("English, Greek", seen)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("keeps whole names on two lines, then +N more, which expands and collapses", () => {
    // 300 px at 8 px a character: 37 characters a line, 75 in two lines.
    stubLayout({ width: 300 });
    render(<FoldedNameList items={countries} about="countries" />);
    const more = screen.getByRole("button", { name: /^\+\d+ more countries$/ });
    const hidden = Number(/\+(\d+)/.exec(more.textContent ?? "")?.[1]);
    const shown = countries.slice(0, countries.length - hidden);
    const text = more.parentElement?.textContent ?? "";
    expect(text).toBe(`${shown.join(", ")} +${hidden} more`);
    expect(text.length).toBeLessThanOrEqual(75);
    expect(text).not.toContain("…");

    fireEvent.click(more);
    expect(
      screen.getByText(countries.join(", "), { ...seen, exact: false }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Show less, countries" }),
    );
    expect(
      screen.getByRole("button", { name: `+${hidden} more countries` }),
    ).toBeInTheDocument();
  });

  it("shows one very long name whole, never cut", () => {
    stubLayout({ width: 100 });
    const name = "The United Kingdom of Great Britain and Northern Ireland";
    render(<FoldedNameList items={[name, "Spain"]} about="countries" />);
    expect(
      screen.getByText(name, { ...seen, exact: false }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "+1 more countries" }),
    ).toBeInTheDocument();
  });

  describe("measured as rendered", () => {
    // Regular glyphs are 8 px, medium ones 9 px; a line is 24 px.
    const REGULAR = 8;
    const MEDIUM = 9;
    const LINE = 24;
    type Token = { ink: number; width: number };

    /**
     * Words break after spaces; a button or a nowrap box moves whole. Text
     * is medium inside a `font-medium` element, regular otherwise.
     */
    const tokensOf = (node: Node, char = REGULAR): Token[] =>
      [...node.childNodes].flatMap((child): Token[] => {
        if (child.nodeType === Node.TEXT_NODE)
          return (child.textContent ?? "")
            .split(/(?<= )/)
            .filter(Boolean)
            .map((text) => ({
              ink: text.trimEnd().length * char,
              width: text.length * char,
            }));
        const element = child as HTMLElement;
        const own = element.classList.contains("font-medium") ? MEDIUM : char;
        if (
          element.tagName === "BUTTON" ||
          element.classList.contains("whitespace-nowrap")
        ) {
          const width = (element.textContent ?? "").length * own;
          return [{ ink: width, width }];
        }
        return tokensOf(element, own);
      });

    /** Greedy line breaking; a trailing space may hang past the edge. */
    const linesOf = (node: Node, width: number) => {
      let lines = 1;
      let used = 0;
      const char =
        node instanceof HTMLElement && node.classList.contains("font-medium")
          ? MEDIUM
          : REGULAR;
      for (const token of tokensOf(node, char)) {
        if (used > 0 && used + token.ink > width) {
          lines += 1;
          used = 0;
        }
        used += token.width;
      }
      return lines;
    };

    const layout = (width: number) => {
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(
        width,
      );
      vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
        function (this: HTMLElement) {
          return linesOf(this, width) * LINE;
        },
      );
    };

    const shownWith = (width: number, items: string[], lines?: number) => {
      layout(width);
      const view = render(
        <FoldedNameList items={items} about="languages" lines={lines} />,
      );
      const more = screen.queryByRole("button", { name: /more languages$/ });
      const hidden = Number(/\+(\d+)/.exec(more?.textContent ?? "")?.[1] ?? 0);
      const paragraph = (more?.parentElement ??
        screen.getByText(/./, {
          ignore: "[aria-hidden='true'], button",
        })) as HTMLElement;
      const result = {
        shown: items.length - hidden,
        lines: linesOf(paragraph, width),
      };
      view.unmount();
      vi.restoreAllMocks();
      return result;
    };

    // "Ab, Cd" (6 x 8) + " " (8) + "+1 more" (7 x 9) = 119 px: the toggle
    // just fits beside the second name at 119 px and not at 118 px.
    it.each([
      [119, 2],
      [118, 1],
    ])("at %s px shows %s names beside +N more on one line", (width, shown) => {
      expect(shownWith(width, ["Ab", "Cd", "Efghijklmnop"], 1)).toEqual({
        shown,
        lines: 1,
      });
    });

    const names = ["Greek", "English", "German", "French", "Italian", "Polish"];

    /** The list as it would show `shown` names, its toggle drawn as such. */
    const listOf = (items: string[], shown: number) => {
      const paragraph = document.createElement("p");
      paragraph.append(items.slice(0, shown).join(", "));
      if (shown < items.length)
        paragraph.append(
          " ",
          Object.assign(document.createElement("span"), {
            className: "font-medium whitespace-nowrap",
            textContent: `+${items.length - shown} more`,
          }),
        );
      return paragraph;
    };

    it(
      "keeps as many names as fit with +N more on two lines, at every width",
      () => {
        for (let width = 100; width <= 400; width += 1) {
          const { shown, lines } = shownWith(width, names);
          expect(lines, `${width} px`).toBeLessThanOrEqual(2);
          if (shown < names.length)
            expect(
              linesOf(listOf(names, shown + 1), width),
              `one more name at ${width} px`,
            ).toBeGreaterThan(2);
        }
      },
      EVERY_WIDTH_TIMEOUT_MS,
    );
  });
});
