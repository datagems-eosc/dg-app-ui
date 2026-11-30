"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useMemo, useState } from "react";
import type {
  ColumnStatistics,
  FileColumn,
  FileRow,
} from "@/types/filePreview";
import styles from "./FilePreviewTable.module.scss";
import MiniHistogram from "./MiniHistogram";

interface FilePreviewTableProps {
  columns: FileColumn[];
  rows: FileRow[];
  totalRows?: number;
  statistics: ColumnStatistics[];
  onShowColumnsClick: () => void;
}

type SortDirection = "asc" | "desc" | null;

function toBound(value: number | string): number {
  return typeof value === "number" ? value : Number.parseFloat(String(value));
}

/**
 * The compact line under a column name: a histogram for a numeric column
 * with a distribution, otherwise the unique count. A missing statistic
 * shows nothing rather than a placeholder.
 */
function ColumnSummary({
  column,
  stats,
}: {
  column: FileColumn;
  stats?: ColumnStatistics;
}) {
  const isNumeric = column.type === "numeric" || column.type === "number";
  if (
    isNumeric &&
    stats?.distribution?.length &&
    stats.min !== undefined &&
    stats.max !== undefined
  ) {
    return (
      <div className={styles.filePreviewTable__histogramContainer}>
        <MiniHistogram
          values={stats.distribution}
          min={toBound(stats.min)}
          max={toBound(stats.max)}
          minLabel={`${stats.min}`}
          maxLabel={`${stats.max}`}
        />
      </div>
    );
  }
  if (stats?.uniqueValues === undefined) return null;
  return (
    <div className={styles.filePreviewTable__description}>
      {stats.uniqueValues.toLocaleString("en-US")} unique
    </div>
  );
}

export default function FilePreviewTable({
  columns,
  rows,
  totalRows,
  statistics,
  onShowColumnsClick,
}: FilePreviewTableProps) {
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);

  const visibleColumns = useMemo(
    () => columns.filter((col) => col.visible),
    [columns],
  );

  const sortedRows = useMemo(() => {
    if (!sortColumn || !sortDirection) return rows;

    return [...rows].sort((a, b) => {
      const cellA = a.cells.find((c) => c.columnId === sortColumn);
      const cellB = b.cells.find((c) => c.columnId === sortColumn);

      const valueA = cellA?.value ?? "";
      const valueB = cellB?.value ?? "";

      if (typeof valueA === "number" && typeof valueB === "number") {
        return sortDirection === "asc" ? valueA - valueB : valueB - valueA;
      }

      const strA = String(valueA).toLowerCase();
      const strB = String(valueB).toLowerCase();

      if (sortDirection === "asc") {
        return strA < strB ? -1 : strA > strB ? 1 : 0;
      }
      return strB < strA ? -1 : strB > strA ? 1 : 0;
    });
  }, [rows, sortColumn, sortDirection]);

  const handleSort = (columnId: string) => {
    if (sortColumn === columnId) {
      if (sortDirection === "asc") {
        setSortDirection("desc");
      } else if (sortDirection === "desc") {
        setSortColumn(null);
        setSortDirection(null);
      }
    } else {
      setSortColumn(columnId);
      setSortDirection("asc");
    }
  };

  return (
    <div className={styles.filePreviewTable}>
      <div className={styles.filePreviewTable__header}>
        <span className="text-sm text-slate-600">
          {rows.length.toLocaleString("en-US")} example rows
          {totalRows !== undefined && Number.isFinite(totalRows)
            ? ` of ${totalRows.toLocaleString("en-US")}`
            : ". Total rows not available."}
        </span>
        <button
          type="button"
          onClick={onShowColumnsClick}
          className={styles.filePreviewTable__columnToggle}
        >
          <span>
            <span style={{ color: "#314158" }}>Showing:</span>{" "}
            {visibleColumns.length} of {columns.length} columns
          </span>
        </button>
      </div>

      <div className={styles.filePreviewTable__wrapper}>
        <table className={styles.filePreviewTable__table}>
          <thead className={styles.filePreviewTable__thead}>
            <tr className={styles.filePreviewTable__headerRow}>
              {visibleColumns.map((column) => (
                <th
                  key={column.id}
                  scope="col"
                  className={styles.filePreviewTable__th}
                  aria-sort={
                    sortColumn === column.id
                      ? sortDirection === "asc"
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  <div className={styles.filePreviewTable__thContent}>
                    <button
                      type="button"
                      onClick={() => handleSort(column.id)}
                      className={styles.filePreviewTable__colName}
                    >
                      {column.name}
                      {sortColumn === column.id && (
                        <div className={styles.filePreviewTable__sortIcons}>
                          {sortDirection === "asc" ? (
                            <ArrowDown
                              className={styles.filePreviewTable__sortIcon}
                            />
                          ) : (
                            <ArrowUp
                              className={styles.filePreviewTable__sortIcon}
                            />
                          )}
                        </div>
                      )}
                    </button>
                    {column.description ? (
                      <div className={styles.filePreviewTable__colDescription}>
                        {column.description}
                      </div>
                    ) : null}
                    <ColumnSummary
                      column={column}
                      stats={statistics.find((s) => s.columnId === column.id)}
                    />
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={styles.filePreviewTable__tbody}>
            {sortedRows.map((row) => (
              <tr key={row.id} className={styles.filePreviewTable__tr}>
                {visibleColumns.map((column) => {
                  const cell = row.cells.find((c) => c.columnId === column.id);
                  return (
                    <td key={column.id} className={styles.filePreviewTable__td}>
                      {cell?.value?.toString() ?? "—"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
