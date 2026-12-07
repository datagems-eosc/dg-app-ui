import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import DatasetProposalBlock, {
  datasetProposalAction,
} from "../DatasetProposalBlock";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

const datasets = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `d${i}`, title: `Dataset ${i}` }));

const selectedIds = (n: number) =>
  Array.from({ length: n }, (_, i) => `selected-${i}`);

describe("datasetProposalAction", () => {
  it.each([
    [1, 3, "Answer from the selected dataset"],
    [2, 1, "Answer from selected datasets"],
    [0, 1, "Select this dataset"],
    [0, 4, "Select these datasets"],
  ])(
    "with %i selected and %i proposed reads %s",
    (selected, proposed, label) => {
      expect(datasetProposalAction(selected, proposed).label).toBe(label);
    },
  );

  it("answers while something is selected and reselects when nothing is", () => {
    expect(datasetProposalAction(1, 2).kind).toBe("answer");
    expect(datasetProposalAction(0, 2).kind).toBe("reselect");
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

  it("answers from the current selection while something is selected", async () => {
    const onConfirm = vi.fn();
    const onReselect = vi.fn();
    render(
      <DatasetProposalBlock
        datasets={datasets(1)}
        selectedDatasetIds={selectedIds(2)}
        onConfirm={onConfirm}
        onReselect={onReselect}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Answer from selected datasets" }),
    );

    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onReselect).not.toHaveBeenCalled();
  });

  it("puts the proposed datasets back when nothing is selected, without answering", async () => {
    const onConfirm = vi.fn();
    const onReselect = vi.fn();
    render(
      <DatasetProposalBlock
        datasets={datasets(2)}
        selectedDatasetIds={selectedIds(0)}
        onConfirm={onConfirm}
        onReselect={onReselect}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Select these datasets" }),
    );

    expect(onReselect).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("switches its label as the selection empties and fills again", () => {
    const props = {
      datasets: datasets(1),
      onConfirm: vi.fn(),
      onReselect: vi.fn(),
    };
    const { rerender } = render(
      <DatasetProposalBlock {...props} selectedDatasetIds={selectedIds(1)} />,
    );
    expect(
      screen.getByRole("button", { name: "Answer from the selected dataset" }),
    ).toBeEnabled();

    rerender(
      <DatasetProposalBlock {...props} selectedDatasetIds={selectedIds(0)} />,
    );
    expect(
      screen.getByRole("button", { name: "Select this dataset" }),
    ).toBeEnabled();

    rerender(
      <DatasetProposalBlock {...props} selectedDatasetIds={selectedIds(1)} />,
    );
    expect(
      screen.getByRole("button", { name: "Answer from the selected dataset" }),
    ).toBeEnabled();
  });

  it("greys the proposed datasets left out of the selection", () => {
    render(
      <DatasetProposalBlock
        datasets={datasets(2)}
        selectedDatasetIds={["d0", "other"]}
        onConfirm={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Open dataset Dataset 0" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Open dataset Dataset 1 (not selected)",
      }),
    ).toBeInTheDocument();
  });

  it("restores the chips when the proposed datasets are selected again", () => {
    const props = {
      datasets: datasets(2),
      onConfirm: vi.fn(),
      onReselect: vi.fn(),
    };
    const { rerender } = render(
      <DatasetProposalBlock {...props} selectedDatasetIds={[]} />,
    );
    expect(
      screen.getAllByRole("button", { name: /\(not selected\)$/ }),
    ).toHaveLength(2);

    rerender(
      <DatasetProposalBlock {...props} selectedDatasetIds={["d0", "d1"]} />,
    );

    expect(
      screen.queryAllByRole("button", { name: /\(not selected\)$/ }),
    ).toHaveLength(0);
  });

  it.each([0, 2])(
    "stays disabled once resolved, with %i selected",
    (selectedCount) => {
      render(
        <DatasetProposalBlock
          datasets={datasets(2)}
          selectedDatasetIds={selectedIds(selectedCount)}
          onConfirm={vi.fn()}
          onReselect={vi.fn()}
          isResolved
        />,
      );

      expect(
        screen.getByRole("button", { name: /^(Answer|Select)/ }),
      ).toBeDisabled();
    },
  );
});
