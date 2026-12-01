import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import SelectedDatasetsPanel from "./SelectedDatasetsPanel";

describe("SelectedDatasetsPanel – notice", () => {
  it("shows a notice under the header", () => {
    render(
      <SelectedDatasetsPanel
        selectedDatasetIds={[]}
        datasets={[]}
        onRemoveDataset={vi.fn()}
        notice={<p>2 datasets were removed</p>}
      />,
    );

    const heading = screen.getByRole("heading", {
      name: "Selected Datasets (0)",
    });
    const notice = screen.getByText("2 datasets were removed");
    expect(screen.getByRole("status")).toContainElement(notice);
    expect(
      heading.compareDocumentPosition(notice) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("keeps an empty status region without a notice, so a later notice is announced", () => {
    render(
      <SelectedDatasetsPanel
        selectedDatasetIds={[]}
        datasets={[]}
        onRemoveDataset={vi.fn()}
      />,
    );

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
