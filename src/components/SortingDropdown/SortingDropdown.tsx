"use client";

import { Radio } from "@ui/Radio";
import { ArrowDownUp } from "lucide-react";
import { type FocusEvent, useEffect, useRef, useState } from "react";

interface SortingOption {
  value: string;
  label: string;
}

interface SortingDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: SortingOption[];
  triggerLabel?: string;
  className?: string;
}

export default function SortingDropdown({
  value,
  onChange,
  options,
  triggerLabel = "Sort by",
  className,
}: SortingDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape, true);
    return () => document.removeEventListener("keydown", closeOnEscape, true);
  }, [isOpen]);

  const closeWhenFocusLeaves = ({
    currentTarget,
    relatedTarget,
  }: FocusEvent<HTMLDivElement>) => {
    if (relatedTarget && !currentTarget.contains(relatedTarget)) {
      setIsOpen(false);
    }
  };

  const selectedOption = options.find((option) => option.value === value);

  return (
    <div
      className={`relative ${className}`}
      ref={dropdownRef}
      onBlur={closeWhenFocusLeaves}
    >
      <div className="flex items-center gap-1 py-2 rounded-md text-body-14-regular text-gray-650">
        <ArrowDownUp className="w-4 h-4 text-icon" />
        <span>{triggerLabel}:</span>
        <button
          ref={triggerRef}
          onClick={() => setIsOpen(!isOpen)}
          className="text-gray-750 !underline text-body-14-medium cursor-pointer hover:text-gray-900 transition-colors focus-visible:outline-none"
        >
          {selectedOption?.label || "Name (A-Z)"}
        </button>
      </div>

      {isOpen && (
        <div className="absolute top-full mt-1 w-70 bg-white rounded-lg shadow-s3 border border-slate-200 z-50 right-0">
          <div className="px-6 py-4">
            <h3 className="text-body-16-semibold text-gray-750">Sort by</h3>
          </div>

          <div className="px-6 pb-4">
            <Radio
              name="sorting"
              options={options}
              value={value}
              onChange={(newValue) => {
                onChange(newValue);
                setIsOpen(false);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
