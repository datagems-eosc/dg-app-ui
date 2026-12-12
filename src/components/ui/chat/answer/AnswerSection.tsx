"use client";

import { useMemo } from "react";
import { AnswerSqlView } from "@/components/PowerSearch/AnswerSqlView";
import { InlineNotice } from "@/components/ui/Notice";
import { interpretAnswerData } from "@/lib/answerData/interpret";
import type { QueryLocation } from "@/lib/answerData/queryLocation";
import type { Message } from "@/types/chat";
import { AnswerDataPanel } from "./AnswerDataPanel";
import { downloadAnswerCsv, downloadChartImage } from "./downloads";
import { QueryLocationMap } from "./QueryLocationMap";

interface AnswerSectionProps {
  message: Pick<Message, "tableData" | "sqlQuery">;
  location: QueryLocation | null;
}

/**
 * An answer's data: one panel with Table, Chart and SQL views, then the
 * query-location map when the answer's location can be read.
 */
export function AnswerSection({ message, location }: AnswerSectionProps) {
  const data = useMemo(
    () => interpretAnswerData(message.tableData),
    [message.tableData],
  );
  const sqlView = message.sqlQuery ? (
    <AnswerSqlView sql={message.sqlQuery} />
  ) : undefined;
  // An empty table (no columns) is no table, not an unreadable one.
  const unreadable =
    data === null &&
    Array.isArray(message.tableData?.columns) &&
    message.tableData.columns.length > 0;
  if (!data && !sqlView && !location && !unreadable) return null;

  return (
    <div className="flex flex-col gap-4">
      {unreadable && (
        <InlineNotice
          tone="neutral"
          title="The answer's table couldn't be shown."
        />
      )}
      {(data || sqlView) && (
        <AnswerDataPanel
          data={data}
          sqlView={sqlView}
          onDownloadCsv={() => {
            if (message.tableData)
              downloadAnswerCsv(message.tableData, data?.dateRange ?? null);
          }}
          onDownloadChart={(chart) =>
            downloadChartImage(chart, data?.dateRange ?? null)
          }
        />
      )}
      {location && (
        // A new location starts a fresh map, including after a failed one.
        <QueryLocationMap
          key={`${location.latitude},${location.longitude}`}
          location={location}
        />
      )}
    </div>
  );
}
