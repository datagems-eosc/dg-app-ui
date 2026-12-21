"use client";

import { Checkbox } from "@ui/Checkbox";
import { useId } from "react";
import { cn } from "@/lib/utils";

interface DatasetChoiceRowProps {
  id: string;
  name: string;
  headline?: string;
  checked: boolean;
  onToggle: (id: string) => void;
  disabled?: boolean;
}

export default function DatasetChoiceRow({
  id,
  name,
  headline,
  checked,
  onToggle,
  disabled = false,
}: DatasetChoiceRowProps) {
  const rowId = useId();
  const checkboxId = `${rowId}-checkbox`;
  const nameId = `${rowId}-name`;
  const headlineId = `${rowId}-headline`;

  return (
    <label
      htmlFor={checkboxId}
      title={headline}
      className={cn(
        "flex items-start gap-3 rounded-xl border px-4 py-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-850 has-[:focus-visible]:ring-offset-1",
        checked
          ? "border-blue-300 bg-blue-50"
          : "border-slate-200 bg-white hover:border-slate-350",
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
      )}
    >
      <Checkbox
        id={checkboxId}
        checked={checked}
        onChange={() => onToggle(id)}
        disabled={disabled}
        labelledBy={nameId}
        describedBy={headline ? headlineId : undefined}
        className="mt-1 shrink-0"
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span
          id={nameId}
          className="text-body-16-semibold break-words text-gray-750"
        >
          {name}
        </span>
        {headline ? (
          <span
            id={headlineId}
            className="text-body-14-regular line-clamp-2 break-words text-gray-650"
          >
            {headline}
          </span>
        ) : null}
      </span>
    </label>
  );
}
