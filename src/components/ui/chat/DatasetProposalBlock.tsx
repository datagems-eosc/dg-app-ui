"use client";

import { Button } from "@ui/Button";
import { Chip } from "@ui/Chip";
import { useRouter } from "next/navigation";
import { getNavigationUrl } from "@/lib/utils";

export function datasetProposalPrompt(count: number): string {
  return count === 1
    ? "This dataset looks relevant to your question. Use it to answer?"
    : `These ${count} datasets look relevant to your question. Use them to answer?`;
}

/**
 * What the proposal button does (D14, placeholder wording HI-06): answer from
 * the current chat selection while it holds anything, otherwise put the
 * proposed datasets back into the selection.
 */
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
  /** Datasets in the chat selection now; defaults to the proposal's count. */
  selectedCount?: number;
  /** Answers from the current selection. */
  onConfirm: () => void;
  /** Puts the proposed datasets back into the selection. */
  onReselect?: () => void;
  isSubmitting?: boolean;
  isResolved?: boolean;
}

export default function DatasetProposalBlock({
  datasets,
  selectedCount = datasets.length,
  onConfirm,
  onReselect,
  isSubmitting = false,
  isResolved = false,
}: DatasetProposalBlockProps) {
  const router = useRouter();
  const action = datasetProposalAction(selectedCount, datasets.length);

  return (
    <div className="space-y-4">
      <p className="text-body-16-regular text-gray-750">
        {datasetProposalPrompt(datasets.length)}
      </p>

      <div className="flex flex-wrap gap-2">
        {datasets.map((dataset) => (
          <button
            key={dataset.id}
            type="button"
            onClick={() =>
              router.push(getNavigationUrl(`/datasets/${dataset.id}`))
            }
            className="cursor-pointer"
            aria-label={`Open dataset ${dataset.title}`}
          >
            <Chip color="info" variant="regular" size="sm">
              {dataset.title}
            </Chip>
          </button>
        ))}
      </div>

      <Button
        variant="primary"
        size="md"
        onClick={action.kind === "answer" ? onConfirm : onReselect}
        disabled={isSubmitting || isResolved || datasets.length === 0}
      >
        {action.label}
      </Button>
    </div>
  );
}
