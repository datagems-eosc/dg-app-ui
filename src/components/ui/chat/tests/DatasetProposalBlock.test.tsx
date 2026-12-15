import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import DatasetProposalBlock, {
  datasetProposalAction,
} from "../DatasetProposalBlock";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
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
      screen.getByRole("button", { name: "Dataset 0", pressed: true }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Dataset 1", pressed: false }),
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
      screen.getAllByRole("button", { name: /^Dataset/, pressed: false }),
    ).toHaveLength(2);

    rerender(
      <DatasetProposalBlock {...props} selectedDatasetIds={["d0", "d1"]} />,
    );

    expect(
      screen.queryAllByRole("button", { name: /^Dataset/, pressed: false }),
    ).toHaveLength(0);
  });

  it("toggles a dataset from its chip instead of opening it", async () => {
    const onToggleDataset = vi.fn();
    render(
      <DatasetProposalBlock
        datasets={datasets(2)}
        selectedDatasetIds={["d0"]}
        onConfirm={vi.fn()}
        onToggleDataset={onToggleDataset}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Dataset 0" }));
    await userEvent.click(screen.getByRole("button", { name: "Dataset 1" }));

    expect(onToggleDataset.mock.calls).toEqual([
      ["d0", "Dataset 0"],
      ["d1", "Dataset 1"],
    ]);
    expect(push).not.toHaveBeenCalled();
  });

  it("disables the chips while a request is pending", async () => {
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

    const chip = screen.getByRole("button", { name: "Dataset 0" });
    expect(chip).toBeDisabled();
    await userEvent.click(chip);
    expect(onToggleDataset).not.toHaveBeenCalled();
  });

  it("keeps the chips usable on an answered proposal", () => {
    render(
      <DatasetProposalBlock
        datasets={datasets(1)}
        selectedDatasetIds={[]}
        onConfirm={vi.fn()}
        onToggleDataset={vi.fn()}
        isResolved
      />,
    );

    expect(screen.getByRole("button", { name: "Dataset 0" })).toBeEnabled();
  });

  it("hides its button when it is not the latest proposal, keeping the chips", () => {
    render(
      <DatasetProposalBlock
        datasets={datasets(2)}
        selectedDatasetIds={["d0"]}
        onConfirm={vi.fn()}
        onReselect={vi.fn()}
        showAction={false}
      />,
    );

    expect(
      screen.queryByRole("button", { name: /^(Answer|Select)/ }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Dataset/ })).toHaveLength(2);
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
