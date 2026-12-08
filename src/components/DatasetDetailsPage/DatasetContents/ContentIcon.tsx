import {
  File,
  FileJson,
  FileSpreadsheet,
  FileText,
  Table2,
} from "lucide-react";
import type { ContentKind } from "@/lib/datasetContents";
import { cn } from "@/lib/utils";

/** The icon of a file by its format, or of a sheet or table. */
export function ContentIcon({
  kind,
  format,
  className,
}: {
  kind: ContentKind;
  format?: string;
  className?: string;
}) {
  const Icon =
    kind !== "file"
      ? Table2
      : format === "PDF"
        ? FileText
        : format === "JSON"
          ? FileJson
          : format === "CSV" || format === "Excel"
            ? FileSpreadsheet
            : File;
  return (
    <Icon aria-hidden="true" className={cn("size-5 shrink-0", className)} />
  );
}
