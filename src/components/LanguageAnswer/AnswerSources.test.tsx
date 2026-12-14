import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Passage } from "@/lib/languageAnalysis/parse";
import { AnswerSources } from "./AnswerSources";

const passages: Passage[] = [
  {
    content: "Vienna lies on the Danube.",
    datasetId: "d1",
    title: "Danube",
    features: null,
  },
  {
    content: "The old town of Vienna is a heritage site.",
    datasetId: "d2",
    title: "Old town",
    features: null,
  },
  {
    content: "Vienna hosts many coffee houses.",
    datasetId: "d3",
    title: "Coffee houses",
    features: null,
  },
];

const next = () => screen.getByRole("button", { name: "Next passage" });
const previous = () => screen.getByRole("button", { name: "Previous passage" });

describe("AnswerSources", () => {
  it("renders nothing without passages", () => {
    const { container } = render(<AnswerSources passages={[]} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("shows the first passage with its number, title, text and position", () => {
    render(<AnswerSources passages={passages} />);

    const region = screen.getByRole("region", { name: "Sources" });
    expect(region).toHaveTextContent("1 of 3");
    expect(screen.getByRole("heading", { name: "Danube" })).toBeInTheDocument();
    expect(screen.getByText("Vienna lies on the Danube.")).toBeInTheDocument();
    expect(screen.getByText("1", { selector: "span" })).toBeInTheDocument();
    expect(previous()).toBeDisabled();
    expect(next()).toBeEnabled();
  });

  it("pages to the last passage and disables next there", () => {
    render(<AnswerSources passages={passages} />);

    fireEvent.click(next());
    fireEvent.click(next());

    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    expect(
      screen.getByText("Vienna hosts many coffee houses."),
    ).toBeInTheDocument();
    expect(next()).toBeDisabled();
    expect(previous()).toBeEnabled();
  });

  it("announces the shown passage politely", () => {
    render(<AnswerSources passages={passages} />);

    expect(
      screen.getByText("Vienna lies on the Danube.").closest("[aria-live]"),
    ).toHaveAttribute("aria-live", "polite");
  });

  it("links Open dataset to the shown passage's dataset in the same tab", () => {
    render(<AnswerSources passages={passages} />);

    const link = () => screen.getByRole("link", { name: /open dataset/i });
    expect(link()).toHaveAttribute("href", "/datasets/d1");
    expect(link()).not.toHaveAttribute("target");

    fireEvent.click(next());
    expect(link()).toHaveAttribute("href", "/datasets/d2");
  });

  it("shows no Open dataset and no title line for a passage without them", () => {
    render(
      <AnswerSources
        passages={[{ content: "Untitled text.", features: null }]}
      />,
    );

    expect(
      screen.queryByRole("link", { name: /open dataset/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
    expect(screen.getByText("Untitled text.")).toBeInTheDocument();
    expect(screen.getByText("1 of 1")).toBeInTheDocument();
  });

  it("encodes the dataset ID in the link", () => {
    render(
      <AnswerSources
        passages={[{ content: "Text.", datasetId: "a/b c", features: null }]}
      />,
    );

    expect(screen.getByRole("link", { name: /open dataset/i })).toHaveAttribute(
      "href",
      "/datasets/a%2Fb%20c",
    );
  });

  it("follows a controlled selection and reports moves", () => {
    const onSelect = vi.fn();
    render(
      <AnswerSources
        passages={passages}
        selectedIndex={1}
        onSelect={onSelect}
      />,
    );

    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    fireEvent.click(next());

    expect(onSelect).toHaveBeenCalledWith(2);
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
  });
});
