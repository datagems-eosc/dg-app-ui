"use client";

import { useId } from "react";
import type { FilePreviewTab } from "@/types/filePreview";
import styles from "./FilePreviewTabs.module.scss";

/** The file card adds the profiler's Summary before the data tabs. */
export type ContentTab = FilePreviewTab | "summary";

interface FilePreviewTabsProps<T extends ContentTab> {
  idPrefix?: string;
  /** The tabs the selection has, in order. */
  tabs: readonly T[];
  hasQualityReport?: boolean;
  activeTab: T;
  onTabChange: (tab: T) => void;
}

const LABELS: Record<ContentTab, string> = {
  summary: "Summary",
  preview: "Preview",
  statistics: "Statistics",
  dataQuality: "Data quality",
};

/** The tabs of tabular data, without the profiler's Summary. */
export const DATA_TABS: readonly FilePreviewTab[] = [
  "preview",
  "statistics",
  "dataQuality",
];

export default function FilePreviewTabs<T extends ContentTab>({
  idPrefix,
  tabs: keys,
  hasQualityReport = false,
  activeTab,
  onTabChange,
}: FilePreviewTabsProps<T>) {
  const generatedId = useId();
  const prefix = idPrefix ?? generatedId;
  const tabs = keys.map((key) => ({ key, label: LABELS[key] }));
  return (
    <div
      className={styles.filePreviewTabs}
      role="tablist"
      aria-label="File preview"
    >
      {tabs.map((tab, index) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          id={`${prefix}-${tab.key}`}
          aria-controls={`${prefix}-panel`}
          aria-selected={activeTab === tab.key}
          tabIndex={activeTab === tab.key ? 0 : -1}
          onKeyDown={(event) => {
            const targets: Record<string, number> = {
              Home: 0,
              End: tabs.length - 1,
              ArrowRight: (index + 1) % tabs.length,
              ArrowLeft: (index + tabs.length - 1) % tabs.length,
            };
            const next = targets[event.key];
            if (next === undefined) return;
            event.preventDefault();
            onTabChange(tabs[next].key);
            event.currentTarget.parentElement
              ?.querySelectorAll<HTMLButtonElement>("[role=tab]")
              [next]?.focus();
          }}
          onClick={() => onTabChange(tab.key)}
          className={`${styles.filePreviewTabs__tab} ${
            activeTab === tab.key ? styles["filePreviewTabs__tab--active"] : ""
          }`}
        >
          <span
            className={
              tab.key === "dataQuality" && hasQualityReport
                ? styles["filePreviewTabs__tab--ai"]
                : ""
            }
          >
            {tab.label}
          </span>
          {tab.key === "dataQuality" && hasQualityReport && (
            <span className={styles.filePreviewTabs__aiLabel}>AI</span>
          )}
        </button>
      ))}
    </div>
  );
}
