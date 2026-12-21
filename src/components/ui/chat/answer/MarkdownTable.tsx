import { Children, isValidElement, type ReactNode } from "react";
import type { ExtraProps } from "react-markdown";
import { uniqueColumnNames } from "@/lib/answerData/csv";
import { interpretAnswerData, numberOf } from "@/lib/answerData/interpret";
import { imageText } from "@/lib/generatedMarkdown";
import type { TableData } from "@/types/chat";
import { AnswerDataPanel } from "./AnswerDataPanel";
import { downloadAnswerCsv, downloadChartImage } from "./downloads";

type MarkdownElement = NonNullable<ExtraProps["node"]>;
type MarkdownElementProps = ExtraProps & { children?: ReactNode };

const elementsIn = (children: ReactNode) =>
  Children.toArray(children).filter(isValidElement<MarkdownElementProps>);

const isFootnoteMarker = ({ tagName }: MarkdownElement) => tagName === "sup";

const textOf = (node: MarkdownElement["children"][number]): string => {
  if (node.type === "text") return node.value;
  if (node.type !== "element" || isFootnoteMarker(node)) return "";
  if (node.tagName === "br") return "\n";
  if (node.tagName === "img") return imageText(node.properties.alt);
  return node.children.map(textOf).join("");
};

const cellText = ({ node }: MarkdownElementProps): string =>
  node ? textOf(node).trim() : "";

const cellValue = (text: string): string | number =>
  numberOf(text, true) ?? text;

function readMarkdownTable(children: ReactNode) {
  const [header = [], ...body] = elementsIn(children)
    .flatMap((section) => elementsIn(section.props.children))
    .map((row) => elementsIn(row.props.children).map((cell) => cell.props));
  const names = uniqueColumnNames(
    header.map((cell, index) => cellText(cell) || `Column ${index + 1}`),
  );
  const table: TableData = {
    columns: names.map((name, columnNumber) => ({ columnNumber, name })),
    rows: body.map((cells, rowNumber) => ({
      rowNumber,
      cells: cells.map((cell, index) => ({
        column: names[index],
        value: cellValue(cellText(cell)),
      })),
    })),
  };
  return { table, body };
}

export function MarkdownTable({ children }: MarkdownElementProps) {
  const { table, body } = readMarkdownTable(children);
  const data = interpretAnswerData(table, { namesAsLabels: true });
  const dateRange = data?.dateRange ?? null;
  const writtenCells = body.map((cells) =>
    cells.map((cell, index) =>
      data?.columns[index].kind === "time" || !cellText(cell)
        ? undefined
        : cell.children,
    ),
  );

  return (
    <div data-markdown-table className="my-4 first:mt-0 last:mb-0">
      <AnswerDataPanel
        data={data}
        writtenCells={writtenCells}
        onDownloadCsv={() => downloadAnswerCsv(table, dateRange)}
        onDownloadChart={(chart) => downloadChartImage(chart, dateRange)}
      />
    </div>
  );
}
