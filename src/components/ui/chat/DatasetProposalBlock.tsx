"use client";

import { Button } from "@ui/Button";
import { Chip } from "@ui/Chip";

export function datasetProposalPrompt(count: number): string {
  return count === 1
    ? "This dataset looks relevant to your question. Use it to answer?"
    : `These ${count} datasets look relevant to your question. Use them to answer?`;
}

export function datasetProposalAction(
  selectedCount: number,
  proposedCount: number,
): { kind: "answer" | "reselect"; label: string } {
  if (selectedCount > 0) {
    return {
      kind: "answer",
      label:
        selectedCount === 1
          ? "Answer from the selected dataset"
          : "Answer from selected datasets",
    };
  }
  return {
    kind: "reselect",
    label:
      proposedCount === 1 ? "Select this dataset" : "Select these datasets",
  };
}

interface DatasetProposalBlockProps {
  datasets: Array<{ id: string; title: string }>;
  selectedDatasetIds?: string[];
  onConfirm: () => void;
  onReselect?: () => void;
  onToggleDataset?: (id: string, title: string) => void;
  showAction?: boolean;
  isSubmitting?: boolean;
  isResolved?: boolean;
}

export default function DatasetProposalBlock({
  datasets,
  selectedDatasetIds,
  onConfirm,
  onReselect,
  onToggleDataset,
  showAction = true,
  isSubmitting = false,
  isResolved = false,
}: DatasetProposalBlockProps) {
  const action = datasetProposalAction(
    selectedDatasetIds?.length ?? datasets.length,
    datasets.length,
  );
  const isSelected = (id: string) =>
    !selectedDatasetIds || selectedDatasetIds.includes(id);

  return (
    <div className="space-y-4">
      <p className="text-body-16-regular text-gray-750">
        {datasetProposalPrompt(datasets.length)}
      </p>

      <div className="flex flex-wrap gap-2">
        {datasets.map((dataset) => {
          const selected = isSelected(dataset.id);
          return (
            <button
              key={dataset.id}
              type="button"
              onClick={() => onToggleDataset?.(dataset.id, dataset.title)}
              disabled={isSubmitting}
              aria-pressed={selected}
              className="cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Chip
                color={selected ? "info" : "grey"}
                variant="regular"
                size="sm"
              >
                {dataset.title}
              </Chip>
            </button>
          );
        })}
      </div>

      {showAction && (
        <Button
          variant="primary"
          size="md"
          onClick={action.kind === "answer" ? onConfirm : onReselect}
          disabled={isSubmitting || isResolved || datasets.length === 0}
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}
