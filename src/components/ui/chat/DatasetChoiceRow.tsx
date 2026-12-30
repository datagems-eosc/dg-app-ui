"use client";

import { Checkbox } from "@ui/Checkbox";
import { Tooltip } from "@ui/Tooltip";
import { clsx } from "clsx";
import { type RefObject, useId } from "react";
import { cn } from "@/lib/utils";
import { useClampedText, wrappingRulerClass } from "../folding";

const HEADLINE_LINES = 2;
const headlineText = "text-body-14-regular break-words";

interface HeadlineProps {
  id: string;
  text: string;
  shown: string;
  box: RefObject<HTMLSpanElement | null>;
  ruler: RefObject<HTMLSpanElement | null>;
  muted: boolean;
  cut: boolean;
}

function Headline({ id, text, shown, box, ruler, muted, cut }: HeadlineProps) {
  return (
    <span ref={box} className="relative block min-w-0 overflow-hidden">
      <span
        ref={ruler}
        aria-hidden="true"
        className={cn(wrappingRulerClass, headlineText)}
      />
      {cut ? (
        <span id={id} className="sr-only">
          {text}
        </span>
      ) : null}
      <span
        id={cut ? undefined : id}
        aria-hidden={cut || undefined}
        className={clsx(
          headlineText,
          "line-clamp-2",
          muted ? "text-gray-400" : "text-gray-650",
        )}
      >
        {shown}
      </span>
    </span>
  );
}

interface DatasetChoiceRowProps {
  name: string;
  headline?: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
}

export default function DatasetChoiceRow({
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
  const { box, ruler, shown } = useClampedText(headline ?? "", HEADLINE_LINES);
  const cut = Boolean(headline) && shown !== headline;

  return (
    <Tooltip
      content={cut ? (headline ?? "") : ""}
      className="block w-full"
      showOnFocus
    >
      <label
        htmlFor={checkboxId}
        className={cn(
          "flex items-start gap-3 rounded-xl border px-4 py-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-850 has-[:focus-visible]:ring-offset-1",
          checked ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-white",
          disabled
            ? "cursor-not-allowed"
            : cn("cursor-pointer", !checked && "hover:border-slate-350"),
        )}
      >
        <Checkbox
          id={checkboxId}
          checked={checked}
          onChange={onToggle}
          disabled={disabled}
          labelledBy={nameId}
          describedBy={headline ? headlineId : undefined}
          className="mt-1 shrink-0"
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span
            id={nameId}
            className={clsx(
              "text-body-16-semibold break-words",
              disabled ? "text-gray-400" : "text-gray-750",
            )}
          >
            {name}
          </span>
          {headline ? (
            <Headline
              id={headlineId}
              text={headline}
              shown={shown}
              box={box}
              ruler={ruler}
              muted={disabled}
              cut={cut}
            />
          ) : null}
        </span>
      </label>
    </Tooltip>
  );
}
