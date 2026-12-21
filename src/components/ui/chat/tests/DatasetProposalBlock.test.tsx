import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import DatasetProposalBlock, {
  datasetProposalButtonLabel,
} from "../DatasetProposalBlock";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

const datasets = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `d${i}`, title: `Dataset ${i}` }));

const selectedIds = (n: number) =>
  Array.from({ length: n }, (_, i) => `selected-${i}`);

const answerButton = () => screen.getByRole("button", { name: /^Answer from/ });

describe("datasetProposalButtonLabel", () => {
  it.each([
    [0, "Answer from 0 selected datasets"],
    [1, "Answer from 1 selected dataset"],
    [2, "Answer from 2 selected datasets"],
    [3, "Answer from 3 selected datasets"],
  ])("with %i selected reads %s", (selected, label) => {
    expect(datasetProposalButtonLabel(selected)).toBe(label);
  });
});

describe("DatasetProposalBlock", () => {
  it("asks about the proposed datasets, naming their count", () => {
    render(
      <DatasetProposalBlock
        datasets={datasets(4)}
        selectedDatasetIds={selectedIds(4)}
        onConfirm={vi.fn()}
      />,
    );

    expect(
      screen.getByText(
        "These 4 datasets look relevant to your question. Use them to answer?",
      ),
    ).toBeInTheDocument();
  });

  it("uses the singular question for one dataset", () => {
    render(
      <DatasetProposalBlock
        datasets={datasets(1)}
        selectedDatasetIds={selectedIds(1)}
        onConfirm={vi.fn()}
      />,
    );

    expect(
      screen.getByText(
        "This dataset looks relevant to your question. Use it to answer?",
      ),
    ).toBeInTheDocument();
  });

  it("draws one row per dataset in the order given, with its headline", () => {
    render(
      <DatasetProposalBlock
        datasets={[
          { id: "b", title: "Basel weather", headline: "Hourly observations" },
          { id: "a", title: "Airbnb prices" },
        ]}
        selectedDatasetIds={["a", "b"]}
        onConfirm={vi.fn()}
      />,
    );

    const rows = screen.getAllByRole("checkbox");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAccessibleName("Basel weather");
    expect(rows[0]).toHaveAccessibleDescription("Hourly observations");
    expect(rows[1]).toHaveAccessibleName("Airbnb prices");
    expect(rows[1]).not.toHaveAttribute("aria-describedby");
  });

  it("answers from the current selection, counting it in the label", async () => {
    const onConfirm = vi.fn();
    render(
      <DatasetProposalBlock
        datasets={datasets(1)}
        selectedDatasetIds={selectedIds(3)}
        onConfirm={onConfirm}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Answer from 3 selected datasets" }),
    );

    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("is disabled with nothing selected and sends nothing", async () => {
    const onConfirm = vi.fn();
    render(
      <DatasetProposalBlock
        datasets={datasets(2)}
        selectedDatasetIds={[]}
        onConfirm={onConfirm}
      />,
    );

    const button = screen.getByRole("button", {
      name: "Answer from 0 selected datasets",
    });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("follows the selection as it empties and fills again", () => {
    const props = { datasets: datasets(3), onConfirm: vi.fn() };
    const { rerender } = render(
      <DatasetProposalBlock
        {...props}
        selectedDatasetIds={["d0", "d1", "d2"]}
      />,
    );
    expect(answerButton()).toHaveAccessibleName(
      "Answer from 3 selected datasets",
    );

    rerender(
      <DatasetProposalBlock {...props} selectedDatasetIds={["d0", "d2"]} />,
    );
    expect(answerButton()).toHaveAccessibleName(
      "Answer from 2 selected datasets",
    );

    rerender(<DatasetProposalBlock {...props} selectedDatasetIds={[]} />);
    expect(answerButton()).toBeDisabled();

    rerender(<DatasetProposalBlock {...props} selectedDatasetIds={["d1"]} />);
    expect(answerButton()).toHaveAccessibleName(
      "Answer from 1 selected dataset",
    );
    expect(answerButton()).toBeEnabled();
  });

  it("unticks the proposed datasets left out of the selection", () => {
    const props = { datasets: datasets(2), onConfirm: vi.fn() };
    const { rerender } = render(
      <DatasetProposalBlock {...props} selectedDatasetIds={["d0", "other"]} />,
    );

    expect(screen.getByRole("checkbox", { name: "Dataset 0" })).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Dataset 1" }),
    ).not.toBeChecked();

    rerender(
      <DatasetProposalBlock {...props} selectedDatasetIds={["d0", "d1"]} />,
    );

    expect(screen.getByRole("checkbox", { name: "Dataset 1" })).toBeChecked();
  });

  it("toggles a dataset from its row instead of opening it", async () => {
    const onToggleDataset = vi.fn();
    render(
      <DatasetProposalBlock
        datasets={datasets(2)}
        selectedDatasetIds={["d0"]}
        onConfirm={vi.fn()}
        onToggleDataset={onToggleDataset}
      />,
    );

    await userEvent.click(screen.getByText("Dataset 0"));
    await userEvent.click(screen.getByRole("checkbox", { name: "Dataset 1" }));

    expect(onToggleDataset.mock.calls).toEqual([
      ["d0", "Dataset 0"],
      ["d1", "Dataset 1"],
    ]);
    expect(push).not.toHaveBeenCalled();
  });

  it("disables the rows while a request is pending", async () => {
    const onToggleDataset = vi.fn();
    render(
      <DatasetProposalBlock
        datasets={datasets(1)}
        selectedDatasetIds={["d0"]}
        onConfirm={vi.fn()}
        onToggleDataset={onToggleDataset}
        isSubmitting
      />,
    );

    const row = screen.getByRole("checkbox", { name: "Dataset 0" });
    expect(row).toBeDisabled();
    await userEvent.click(screen.getByText("Dataset 0"));
    expect(onToggleDataset).not.toHaveBeenCalled();
    expect(answerButton()).toBeDisabled();
  });

  it("keeps the rows usable on an answered proposal", () => {
    render(
      <DatasetProposalBlock
        datasets={datasets(1)}
        selectedDatasetIds={[]}
        onConfirm={vi.fn()}
        onToggleDataset={vi.fn()}
        isResolved
      />,
    );

    expect(screen.getByRole("checkbox", { name: "Dataset 0" })).toBeEnabled();
  });

  it("hides its button when it is not the latest proposal, keeping the rows", () => {
    const { container } = render(
      <DatasetProposalBlock
        datasets={datasets(2)}
        selectedDatasetIds={["d0"]}
        onConfirm={vi.fn()}
        showAction={false}
      />,
    );

    expect(
      screen.queryByRole("button", { name: /^Answer from/ }),
    ).not.toBeInTheDocument();
    expect(within(container).getAllByRole("checkbox")).toHaveLength(2);
  });

  it.each([0, 2])(
    "stays disabled once resolved, with %i selected",
    (selectedCount) => {
      render(
        <DatasetProposalBlock
          datasets={datasets(2)}
          selectedDatasetIds={selectedIds(selectedCount)}
          onConfirm={vi.fn()}
          isResolved
        />,
      );

      expect(answerButton()).toBeDisabled();
    },
  );
});
