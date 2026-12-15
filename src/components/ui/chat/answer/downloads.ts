import { chartToPng } from "@/lib/answerData/chartImage";
import { fileName, tableToCsv } from "@/lib/answerData/csv";
import type { AnswerData } from "@/lib/answerData/interpret";
import { saveOriginalFile } from "@/lib/fileDownload";
import type { TableData } from "@/types/chat";
import type { ChartDownload } from "./AnswerDataPanel";

/** The answer's rows as returned, as CSV. */
export function downloadAnswerCsv(
  tableData: TableData,
  range: AnswerData["dateRange"],
) {
  saveOriginalFile(
    new Blob([tableToCsv(tableData)], { type: "text/csv;charset=utf-8" }),
    fileName(range, "csv"),
  );
}

/** The chart as displayed, as a PNG. Nothing is saved when it cannot be drawn. */
export async function downloadChartImage(
  { svg, title, legend }: ChartDownload,
  range: AnswerData["dateRange"],
) {
  if (!svg) return;
  try {
    saveOriginalFile(
      await chartToPng(svg, { title, legend }),
      fileName(range, "png"),
    );
  } catch {
    // A browser that cannot draw the SVG leaves the CSV and table available.
  }
}
