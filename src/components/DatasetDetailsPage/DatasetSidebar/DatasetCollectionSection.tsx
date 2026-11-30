"use client";

import { Button } from "@ui/Button";
import { Plus } from "lucide-react";
import type { Collection } from "@/data/dataset";
import DatasetSidebarSection from "./DatasetSidebarSection";

interface DatasetCollectionSectionProps {
  collections: readonly Pick<Collection, "id" | "name">[];
  onAddClick: () => void;
}

export default function DatasetCollectionSection({
  collections,
  onAddClick,
}: DatasetCollectionSectionProps) {
  return (
    <DatasetSidebarSection
      title="Collections"
      action={
        <Button
          variant="outline"
          size="sm"
          aria-label="Add to collection"
          onClick={onAddClick}
          className="shrink-0 gap-1.5 max-lg:h-11"
        >
          <Plus aria-hidden="true" className="size-4" />
          Add
        </Button>
      }
      items={collections
        .map(({ id, name }) => ({ id, label: name.trim() }))
        .filter(({ label }) => label.length > 0)}
      empty="Not in a collection"
    />
  );
}
