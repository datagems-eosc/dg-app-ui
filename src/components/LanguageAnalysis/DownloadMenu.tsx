"use client";

import { Button } from "@ui/Button";
import { Dropdown, DropdownItem } from "flowbite-react";
import { Download } from "lucide-react";
import type { AnalysisFileFormat } from "@/lib/languageAnalysis/export";

interface DownloadMenuProps {
  onDownload: (format: AnalysisFileFormat) => void;
  disabled: boolean;
}

export function DownloadMenu({ onDownload, disabled }: DownloadMenuProps) {
  return (
    <Dropdown
      label=""
      placement="bottom-end"
      renderTrigger={() => (
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Download analysis"
          disabled={disabled}
          className="h-10 w-10"
        >
          <Download size={16} aria-hidden />
        </Button>
      )}
    >
      <DropdownItem onClick={() => onDownload("json")}>
        Download JSON
      </DropdownItem>
      <DropdownItem onClick={() => onDownload("csv")}>
        Download CSV
      </DropdownItem>
    </Dropdown>
  );
}
