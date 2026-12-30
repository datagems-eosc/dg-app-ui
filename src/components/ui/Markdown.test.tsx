import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Markdown from "./Markdown";

describe("Markdown", () => {
  it("renders headings, emphasis, lists, links and code", () => {
    const { container } = render(
      <Markdown
        content={[
          "## Heading",
          "",
          "**bold** and *italic*",
          "",
          "- one",
          "- two",
          "",
          "1. first",
          "2. second",
          "",
          "[example](https://example.com)",
          "",
          "`inline`",
          "",
          "```",
          "block",
          "```",
        ].join("\n")}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 2, name: "Heading" }),
    ).toBeInTheDocument();
    expect(container.querySelector("strong")).toHaveTextContent("bold");
    expect(container.querySelector("em")).toHaveTextContent("italic");
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(container.querySelectorAll("code").length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector("pre")).toBeInTheDocument();
  });

  it("opens links in a new tab with a safe rel", () => {
    render(<Markdown content="[example](https://example.com)" />);

    const link = screen.getByRole("link", { name: "example" });
    expect(link).toHaveAttribute("href", "https://example.com");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("strips raw HTML and script payloads", () => {
    const { container } = render(
      <Markdown content={"Hello<script>window.__pwned = true;</script>"} />,
    );

    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("Hello");
  });

  it("neutralises event-handler attributes on embedded HTML", () => {
    const { container } = render(
      <Markdown content={'<img src="x" onerror="window.__pwned = true;">'} />,
    );

    expect(container.querySelector("[onerror]")).toBeNull();
    expect(container.innerHTML).not.toContain("onerror");
  });

  it("blocks javascript: URI schemes on links", () => {
    const { container } = render(
      <Markdown content={"[click](javascript:alert(1))"} />,
    );

    for (const anchor of Array.from(container.querySelectorAll("a"))) {
      expect(anchor.getAttribute("href") ?? "").not.toContain("javascript:");
    }
    expect(container.innerHTML).not.toContain("javascript:");
  });

  it("renders a quote as a quote", () => {
    render(<Markdown content="> Measured at the station" />);

    expect(screen.getByRole("blockquote")).toHaveTextContent(
      "Measured at the station",
    );
    expect(screen.getByRole("blockquote")).toHaveClass("border-l-4");
  });

  it("scrolls a wide table inside its own box and keeps column alignment", () => {
    render(
      <Markdown
        content={["| City | Rain |", "| :--- | ---: |", "| Athens | 12 |"].join(
          "\n",
        )}
      />,
    );

    const table = screen.getByRole("table");
    expect(table.parentElement).toHaveClass("overflow-x-auto");
    expect(screen.getByRole("columnheader", { name: "City" })).toHaveStyle({
      textAlign: "left",
    });
    expect(screen.getByRole("columnheader", { name: "Rain" })).toHaveStyle({
      textAlign: "right",
    });
    expect(screen.getByRole("cell", { name: "12" })).toHaveStyle({
      textAlign: "right",
    });
  });

  it("leaves quotes and tables unstyled in the compact variant", () => {
    const { container } = render(
      <Markdown
        variant="compact"
        content={["> Quote", "", "| City |", "| --- |", "| Athens |"].join(
          "\n",
        )}
      />,
    );

    expect(container.querySelector("blockquote")).not.toHaveAttribute("class");
    expect(container.querySelector("table")).not.toHaveAttribute("class");
    expect(container.querySelector(".overflow-x-auto")).toBeNull();
  });

  it("renders nothing for empty content", () => {
    const { container } = render(<Markdown content="   " />);

    expect(container).toBeEmptyDOMElement();
  });

  it("loads images from a description", () => {
    render(<Markdown content="![Station map](https://example.org/map.png)" />);

    expect(screen.getByRole("img", { name: "Station map" })).toHaveAttribute(
      "src",
      "https://example.org/map.png",
    );
  });
});

describe("Markdown for generated text", () => {
  it.each([
    [
      "its alternative text",
      "![Station map](https://example.org/map.png)",
      "Station map",
    ],
    [
      '"Image" without alternative text',
      "![](https://example.org/map.png)",
      "Image",
    ],
    [
      "the alternative text of an image by reference",
      "![Map][1]\n\n[1]: https://example.org/map.png",
      "Map",
    ],
  ])("shows %s instead of loading the image", (_, content, text) => {
    const { container } = render(<Markdown generated content={content} />);

    expect(container).toHaveTextContent(text);
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).not.toContain("example.org");
  });

  it.each([
    [
      "the whole text",
      "<div>Answer in html</div>",
      "<div>Answer in html</div>",
    ],
    [
      "an image with a handler",
      "<img src=x onerror=alert(1)>",
      "<img src=x onerror=alert(1)>",
    ],
    ["a script", "<script>alert(1)</script>", "<script>alert(1)</script>"],
    ["a block in a list", "- <div>Item</div>", "<div>Item</div>"],
    ["a block in a quote", "> <div>Quote</div>", "<div>Quote</div>"],
    [
      "only tags in one line",
      "<img src=x> <img src=y>",
      "<img src=x> <img src=y>",
    ],
  ])("shows raw HTML as plain text: %s", (_, content, text) => {
    const { container } = render(<Markdown generated content={content} />);

    expect(container).toHaveTextContent(text);
    expect(container.querySelector("img, script")).toBeNull();
  });

  it("keeps the words around inline tags", () => {
    const { container } = render(
      <Markdown generated content="It was <b>dry</b> in July" />,
    );

    expect(container).toHaveTextContent("It was dry in July");
    expect(container.querySelector("b")).toBeNull();
  });

  it("breaks the line at <br> in a table cell", () => {
    render(<Markdown generated content={"| Rain |\n| --- |\n| 1<br>2 |"} />);

    const cell = screen.getByRole("cell");
    expect(cell.innerHTML).toBe("1<br>2");
  });

  it.each([
    ["<br> before a new line", "one<br/>\ntwo"],
    ["two spaces at the end of a line", "one  \ntwo"],
  ])("breaks the line once for %s", (_, content) => {
    const { container } = render(<Markdown generated content={content} />);

    expect(container.querySelector("p")?.innerHTML).toBe("one<br>two");
  });

  it("breaks the line at <br> inside a block of HTML", () => {
    const { container } = render(
      <Markdown generated content="<div>one<br>two</div>" />,
    );

    expect(container.querySelector("p")?.innerHTML).toBe(
      "&lt;div&gt;one<br>two&lt;/div&gt;",
    );
  });

  it("keeps HTML inside code as written", () => {
    const { container } = render(
      <Markdown generated content={"Use `<br>` here"} />,
    );

    expect(container.querySelector("code")).toHaveTextContent("<br>");
  });

  it("does not make a script link clickable", () => {
    const { container } = render(
      <Markdown generated content="[open](javascript:alert(1))" />,
    );

    expect(container).toHaveTextContent("open");
    expect(container.innerHTML).not.toContain("javascript:");
  });

  it("shows dollar amounts as written", () => {
    const { container } = render(
      <Markdown generated content="The price rose from $5 to $10." />,
    );

    expect(container).toHaveTextContent("The price rose from $5 to $10.");
  });
});
