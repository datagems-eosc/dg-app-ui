"use client";

import type { ReactNode } from "react";
import { formatCell } from "@/lib/answerData/format";
import type { AnswerColumn, AnswerData } from "@/lib/answerData/interpret";
import { parseTimeValue } from "@/lib/answerData/timeValue";

export type WrittenCells = ReactNode[][];

interface AnswerTableProps {
  data: AnswerData;
  writtenCells?: WrittenCells;
}

function MissingCell() {
  return (
    <>
      <span className="text-slate-400" aria-hidden="true">
        —
      </span>
      <span className="sr-only">No value</span>
    </>
  );
}

function Cell({ column, value }: { column: AnswerColumn; value: unknown }) {
  if (value === null || value === undefined || value === "") {
    return <MissingCell />;
  }
  if (column.kind === "time" && parseTimeValue(value) === null) {
    // Shown as returned, with the reason it is not on the chart.
    return (
      <>
        {formatCell(column, value)}
        <span className="text-descriptions-12-regular text-gray-650">
          {" "}
          · date not recognised
        </span>
      </>
    );
  }
  return <>{formatCell(column, value)}</>;
}

/** The returned rows in returned order: fixed height, header stays on top. */
export function AnswerTable({ data, writtenCells }: AnswerTableProps) {
  return (
    <section
      tabIndex={0}
      aria-label="Answer table"
      className="max-h-80 overflow-auto focus-visible:outline-2 focus-visible:outline-blue-500"
    >
      <table className="min-w-full border-separate border-spacing-0">
        <thead>
          <tr>
            {data.columns.map((column) => (
              <th
                key={column.name}
                scope="col"
                className={`sticky top-0 whitespace-nowrap border-b border-slate-200 bg-slate-75 px-3.5 py-2 align-top text-body-14-medium text-gray-650 [&+th]:border-l ${
                  column.kind === "number" ? "text-right" : "text-left"
                }`}
              >
                {column.label}
                {!writtenCells && (
                  <code className="block font-mono text-xs font-normal text-slate-400">
                    {column.name}
                  </code>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((row, rowIndex) => (
            <tr key={row.rowNumber}>
              {data.columns.map((column, columnIndex) => (
                <td
                  key={column.name}
                  className={`whitespace-nowrap border-b border-slate-200 px-3.5 py-2 text-body-14-regular text-slate-850 tabular-nums [&+td]:border-l ${
                    column.kind === "number" ? "text-right" : "text-left"
                  }`}
                >
                  {writtenCells?.[rowIndex][columnIndex] ? (
                    <span
                      className={
                        column.kind === "text"
                          ? "block w-max max-w-80 whitespace-normal"
                          : undefined
                      }
                    >
                      {writtenCells[rowIndex][columnIndex]}
                    </span>
                  ) : (
                    <Cell column={column} value={row.cells[column.name]} />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
