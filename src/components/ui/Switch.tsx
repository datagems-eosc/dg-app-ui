import type React from "react";
import { cn } from "@/lib/utils";

type SwitchIcon = React.ComponentType<{ className?: string }>;

interface SwitchProps {
  leftIcon?: SwitchIcon;
  rightIcon?: SwitchIcon;
  value: "left" | "right";
  onChange: (value: "left" | "right") => void;
  label: string;
  leftLabel: string;
  rightLabel: string;
  iconOnly?: boolean;
  variant?: "outline" | "filled";
}

export default function Switch({
  leftIcon: LeftIcon,
  rightIcon: RightIcon,
  value,
  onChange,
  label,
  leftLabel,
  rightLabel,
  iconOnly = false,
  variant = "outline",
}: SwitchProps) {
  const filled = variant === "filled";
  const showLabels = !iconOnly || !LeftIcon || !RightIcon;
  const options = [
    { side: "left", Icon: LeftIcon, text: leftLabel },
    { side: "right", Icon: RightIcon, text: rightLabel },
  ] as const;

  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "relative grid-cols-2 rounded-full",
        filled
          ? "grid w-full bg-slate-100 p-1"
          : "inline-grid border border-slate-350 bg-white p-0.5 shadow-s1",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute",
          filled ? "inset-1" : "inset-0.5",
        )}
      >
        <span
          className={cn(
            "block h-full w-1/2 rounded-full transition-transform duration-200 ease-out motion-reduce:transition-none",
            filled ? "bg-white" : "bg-slate-200",
            value === "right" && "translate-x-full",
          )}
        />
      </span>
      {options.map(({ side, Icon, text }) => (
        <button
          key={side}
          type="button"
          aria-pressed={value === side}
          aria-label={showLabels ? undefined : text}
          title={text}
          onClick={() => onChange(side)}
          className={cn(
            "relative flex cursor-pointer items-center justify-center gap-1.5 rounded-full py-1 text-gray-650 aria-pressed:text-slate-850 enabled:hover:text-slate-850 focus-visible:ring-2 focus-visible:ring-blue-850 focus-visible:ring-inset disabled:cursor-not-allowed",
            filled
              ? "min-h-11 px-2 text-body-16-regular"
              : "min-h-9 whitespace-nowrap px-3 text-body-14-medium",
          )}
        >
          {Icon && <Icon aria-hidden="true" className="size-4 shrink-0" />}
          {showLabels && <span>{text}</span>}
        </button>
      ))}
    </div>
  );
}
