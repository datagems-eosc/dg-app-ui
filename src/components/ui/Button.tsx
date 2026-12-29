import Link from "next/link";
import type React from "react";
import { cn } from "@/lib/utils";

type ButtonProps = {
  className?: string;
  variant?: "primary" | "outline" | "secondary" | "ghost" | "tertiary";
  size?: "icon" | "sm" | "smPlus" | "md" | "lg";
  disabledTone?: "light" | "dark";
  children: React.ReactNode;
} & (
  | (React.ComponentPropsWithRef<"button"> & { href?: never; busy?: boolean })
  | (React.ComponentProps<typeof Link> & {
      busy?: never;
      disabled?: never;
      "aria-disabled"?: never;
    })
);

export function Button({
  className,
  variant = "primary",
  size = "md",
  children,
  disabledTone = "light",
  ...props
}: ButtonProps) {
  const baseStyles =
    "inline-flex items-center justify-center rounded-3xl shadow-s1 transition-all duration-200 ease-in-out cursor-pointer disabled:cursor-not-allowed aria-disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-offset-4 focus-visible:ring-offset-blue-850 disabled:pointer-events-none aria-disabled:pointer-events-none group relative overflow-hidden";

  const variants = {
    primary:
      "bg-sky-950 border border-sky-950 !text-white hover:bg-sky-900 active:bg-sky-950 hover:shadow-s1 focus-visible:ring-blue-500 disabled:bg-slate-75 aria-disabled:bg-slate-75 disabled:border-slate-75 aria-disabled:border-slate-75 disabled:shadow-none aria-disabled:shadow-none disabled:!text-slate-450 aria-disabled:!text-slate-450 [&>svg]:stroke-white hover:[&>svg]:stroke-white active:[&>svg]:stroke-white disabled:[&>svg]:stroke-white/50 aria-disabled:[&>svg]:stroke-white/50",
    outline:
      "border border-slate-350 bg-white !text-gray-750 hover:bg-slate-75 hover:!text-gray-750 active:bg-slate-100 focus-visible:!text-gray-750 disabled:!text-slate-450 aria-disabled:!text-slate-450 disabled:border-slate-200 aria-disabled:border-slate-200 disabled:shadow-none aria-disabled:shadow-none [&>svg]:stroke-gray-750 hover:[&>svg]:stroke-gray-750 active:[&>svg]:stroke-gray-750 disabled:[&>svg]:stroke-slate-350 aria-disabled:[&>svg]:stroke-slate-350",
    secondary:
      "bg-gray-100 !text-black hover:bg-gray-200 hover:!text-black active:bg-gray-300 active:!text-black hover:shadow-md focus-visible:ring-gray-500 disabled:opacity-50 aria-disabled:opacity-50 [&>svg]:stroke-black hover:[&>svg]:stroke-black active:[&>svg]:stroke-black disabled:[&>svg]:stroke-black/50 aria-disabled:[&>svg]:stroke-black/50",
    ghost:
      "bg-transparent !text-black hover:bg-gray-100 hover:!text-black active:bg-gray-200 active:!text-black hover:shadow-sm focus-visible:ring-gray-500 disabled:opacity-50 aria-disabled:opacity-50 [&>svg]:stroke-black hover:[&>svg]:stroke-black active:[&>svg]:stroke-black disabled:[&>svg]:stroke-black/50 aria-disabled:[&>svg]:stroke-black/50",
    tertiary:
      "bg-slate-100 border border-transparent !text-gray-650 hover:bg-slate-200 hover:!text-gray-650 active:bg-slate-200 focus-visible:ring-gray-500 disabled:opacity-50 aria-disabled:opacity-50 [&>svg]:stroke-gray-650 hover:[&>svg]:stroke-gray-650 active:[&>svg]:stroke-gray-650 rounded-sm",
  };

  const darkDisabledStyles =
    "disabled:bg-sky-950/80 aria-disabled:bg-sky-950/80 disabled:border-transparent aria-disabled:border-transparent disabled:!text-white/60 aria-disabled:!text-white/60 disabled:[&>svg]:stroke-white/60 aria-disabled:[&>svg]:stroke-white/60";

  const sizes = {
    icon: "h-8 w-8 p-1",
    sm: "h-8 px-4 py-2",
    smPlus: "h-8 px-4 py-2",
    md: "h-10 px-4 py-2",
    lg: "h-12 px-6",
  };

  const typography = {
    icon: "",
    sm: "text-descriptions-12-medium",
    smPlus: "text-body-14-regular",
    md: "text-body-14-medium",
    lg: "text-body-14-medium",
  };

  const styles = cn(
    baseStyles,
    variants[variant],
    disabledTone === "dark" && darkDisabledStyles,
    sizes[size],
    typography[size],
    className,
  );
  const ariaDisabled = props.busy || props["aria-disabled"];
  const content = (
    <>
      {variant === "primary" &&
        !props.disabled &&
        ariaDisabled !== true &&
        ariaDisabled !== "true" && (
          <span
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent
                      transform -skew-x-12 -translate-x-full group-hover:translate-x-full
                      transition-transform duration-1000 ease-out pointer-events-none"
          />
        )}
      {children}
    </>
  );

  if (props.href !== undefined) {
    return (
      <Link {...props} className={styles}>
        {content}
      </Link>
    );
  }

  const { busy, onClick, ...buttonProps } = props;
  return (
    <button
      {...buttonProps}
      className={styles}
      aria-busy={busy || buttonProps["aria-busy"]}
      aria-disabled={ariaDisabled}
      onClick={busy ? (event) => event.preventDefault() : onClick}
    >
      {content}
    </button>
  );
}
