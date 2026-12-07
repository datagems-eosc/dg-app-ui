"use client";

import { useState } from "react";
import {
  type DatasetContents as Contents,
  hasDatasetContents,
} from "@/lib/datasetContents";
import { cn } from "@/lib/utils";
import {
  DATASET_CONTENTS_HEADING_ID,
  DATASET_CONTENTS_ID,
} from "../datasetContentsAnchor";
import type { ContentTab } from "../FilePreview/FilePreviewTabs";
import ContentCard from "./ContentCard";
import { ContentPicker, ContentRail } from "./ContentNavigation";
import OtherSummaries from "./OtherSummaries";

type DownloadFile = (
  datasetId: string,
  fileId: string,
  signal?: AbortSignal,
) => Promise<Response>;

interface DatasetContentsProps {
  datasetId: string;
  /** The profile read once by the page (`readDatasetContents`). */
  contents: Contents;
  download: DownloadFile;
  principalId: string | null | undefined;
  /** The dataset grants Download. */
  canDownload: boolean;
}

/**
 * "Inside this dataset": one card for the selected file, Excel sheet or
 * database table, with a list beside it on wide screens and a picker above it
 * on narrow ones.
 */
export default function DatasetContents({
  datasetId,
  contents,
  download,
  principalId,
  canDownload,
}: DatasetContentsProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The tab stays across selections; a selection without it shows its first.
  const [tab, setTab] = useState<ContentTab>("summary");
  const [pickerNameCut, setPickerNameCut] = useState(false);
  const { items } = contents;
  const selected = items.find((item) => item.id === selectedId) ?? items[0];
  const several = items.length > 1;
  const navigation = selected && {
    contents,
    selectedId: selected.id,
    onSelect: setSelectedId,
  };
  const noFiles = !selected && (
    <div className="rounded-2xl border border-slate-200 bg-white">
      <p role="status" className="px-4 py-8 text-sm text-gray-650 sm:px-5">
        {contents.unreadable
          ? "The file profile could not be loaded"
          : "No files in this dataset"}
      </p>
    </div>
  );

  if (!hasDatasetContents(contents)) return noFiles;

  return (
    <section
      id={DATASET_CONTENTS_ID}
      tabIndex={-1}
      aria-labelledby={DATASET_CONTENTS_HEADING_ID}
      className="@container/contents flex scroll-mt-20 flex-col gap-3 outline-none"
    >
      <h2
        id={DATASET_CONTENTS_HEADING_ID}
        className="text-xl leading-snug font-semibold text-gray-750 lg:text-2xl"
      >
        Inside this dataset
      </h2>
      {!selected || !navigation ? (
        <div className="flex flex-col gap-6">
          {noFiles}
          <OtherSummaries summaries={contents.unlinked} />
        </div>
      ) : (
        <div
          className={cn(
            "grid grid-cols-[minmax(0,1fr)] gap-4",
            several &&
              "items-start @4xl/contents:grid-cols-[minmax(0,1fr)_18rem] @4xl/contents:gap-6",
          )}
        >
          <div className="flex min-w-0 flex-col gap-3 @4xl/contents:gap-6">
            {several && (
              <ContentPicker
                {...navigation}
                className="@4xl/contents:hidden"
                onNameCutChange={setPickerNameCut}
              />
            )}
            <ContentCard
              key={selected.id}
              datasetId={datasetId}
              item={selected}
              showFormat={!contents.sameFormat}
              tab={tab}
              onTabChange={setTab}
              download={download}
              principalId={principalId}
              canDownload={canDownload}
              namedAbove={several}
              pickerNameCut={pickerNameCut}
            />
            <OtherSummaries summaries={contents.unlinked} />
          </div>
          {several && (
            <ContentRail
              {...navigation}
              className="sticky top-22 hidden @4xl/contents:flex"
            />
          )}
        </div>
      )}
    </section>
  );
}
