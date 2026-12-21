"use client";

import { Button } from "@ui/Button";
import DatasetChoiceRow from "@ui/chat/DatasetChoiceRow";
import type { ProposedDataset } from "@/types/chat";

export function datasetProposalPrompt(count: number): string {
  return count === 1
    ? "This dataset looks relevant to your question. Use it to answer?"
    : `These ${count} datasets look relevant to your question. Use them to answer?`;
}

export function datasetProposalButtonLabel(selectedCount: number): string {
  return selectedCount === 1
    ? "Answer from the selected dataset"
    : "Answer from selected datasets";
}

interface DatasetProposalBlockProps {
  datasets: ProposedDataset[];
  selectedDatasetIds?: string[];
  onConfirm: () => void;
  onToggleDataset?: (id: string, title: string) => void;
  showAction?: boolean;
  isSubmitting?: boolean;
  isResolved?: boolean;
}

export default function DatasetProposalBlock({
  datasets,
  selectedDatasetIds,
  onConfirm,
  onToggleDataset,
  showAction = true,
  isSubmitting = false,
  isResolved = false,
}: DatasetProposalBlockProps) {
  const selectedCount = selectedDatasetIds?.length ?? datasets.length;
  const isSelected = (id: string) =>
    !selectedDatasetIds || selectedDatasetIds.includes(id);

  return (
    <div className="space-y-4">
      <p className="text-body-16-regular text-gray-750">
        {datasetProposalPrompt(datasets.length)}
      </p>

      <ul className="flex flex-col gap-2">
        {datasets.map((dataset) => (
          <li key={dataset.id}>
            <DatasetChoiceRow
              id={dataset.id}
              name={dataset.title}
              headline={dataset.headline}
              checked={isSelected(dataset.id)}
              onToggle={() => onToggleDataset?.(dataset.id, dataset.title)}
              disabled={isSubmitting}
            />
          </li>
        ))}
      </ul>

      {showAction && (
        <Button
          variant="primary"
          size="md"
          onClick={onConfirm}
          disabled={isSubmitting || isResolved || selectedCount === 0}
        >
          {datasetProposalButtonLabel(selectedCount)}
        </Button>
      )}
    </div>
  );
}
