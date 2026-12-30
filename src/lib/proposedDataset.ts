import type { ProposedDataset } from "@/types/chat";

interface ReturnedDataset {
  id?: unknown;
  name?: unknown;
  headline?: unknown;
}

export function toProposedDataset(
  dataset: ReturnedDataset | undefined,
): ProposedDataset | null {
  if (typeof dataset?.id !== "string" || typeof dataset.name !== "string") {
    return null;
  }
  const headline =
    typeof dataset.headline === "string" ? dataset.headline.trim() : "";
  return headline
    ? { id: dataset.id, title: dataset.name, headline }
    : { id: dataset.id, title: dataset.name };
}

export function toProposedDatasets(
  datasets: (ReturnedDataset | undefined)[],
): ProposedDataset[] {
  return datasets
    .map(toProposedDataset)
    .filter((entry): entry is ProposedDataset => entry !== null);
}
