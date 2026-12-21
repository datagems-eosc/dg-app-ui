"use client";

import { Button } from "@ui/Button";
import { ErrorMessage } from "@ui/ErrorMessage";
import { FoldedChipList } from "@ui/FoldedChipList";
import { FoldedText } from "@ui/FoldedText";
import { foldToggleClass } from "@ui/folding";
import { ShortenedName } from "@ui/ShortenedName";
import { Download, Maximize2 } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useId, useState } from "react";
import { useFilePreviewContent } from "@/hooks/useFilePreviewContent";
import { useOriginalFileDownload } from "@/hooks/useOriginalFileDownload";
import type { DatasetContentItem } from "@/lib/datasetContents";
import { cn } from "@/lib/utils";
import type { FileColumn, FilePreviewTab } from "@/types/filePreview";
import DataQualityTab from "../FilePreview/DataQualityTab";
import ExtendedFilePreviewModal from "../FilePreview/ExtendedFilePreviewModal";
import FilePreviewTable from "../FilePreview/FilePreviewTable";
import FilePreviewTabs, {
  type ContentTab,
} from "../FilePreview/FilePreviewTabs";
import JsonFilePreview from "../FilePreview/JsonFilePreview";
import ShowColumnsModal from "../FilePreview/ShowColumnsModal";
import StatisticsTab from "../FilePreview/StatisticsTab";
import { ContentIcon } from "./ContentIcon";

const PdfFilePreview = dynamic(() => import("../FilePreview/PdfFilePreview"), {
  ssr: false,
});

type DownloadFile = (
  datasetId: string,
  fileId: string,
  signal?: AbortSignal,
) => Promise<Response>;

interface ContentCardProps {
  datasetId: string;
  item: DatasetContentItem;
  /** The dataset mixes formats, so the card states this one's. */
  showFormat: boolean;
  tab: ContentTab;
  onTabChange: (tab: ContentTab) => void;
  download: DownloadFile;
  principalId: string | null | undefined;
  /** The dataset grants Download. */
  canDownload: boolean;
  /**
   * A picker above the card shows the name below the wide layout, so there
   * the card keeps the name for assistive technology only.
   */
  namedAbove?: boolean;
  pickerNameCut?: boolean;
}

const count = (value: number, one: string) =>
  `${value.toLocaleString("en-US")} ${value === 1 ? one : `${one}s`}`;

/** The tabs this selection has; Summary only when the profile describes it. */
export function tabsOf(item: DatasetContentItem): ContentTab[] {
  const data: ContentTab[] =
    item.entry?.data.type === "tabular"
      ? ["preview", "statistics", "dataQuality"]
      : ["preview"];
  return item.summaries.length > 0 ? ["summary", ...data] : data;
}

function StateMessage({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role="status"
      className="flex flex-col items-start gap-3 px-4 py-8 text-sm text-gray-650 sm:px-5"
    >
      <p>{children}</p>
      {action}
    </div>
  );
}

/** The profiler's text, as large as the Overview description, then Keywords. */
function SummaryPanel({ item }: { item: DatasetContentItem }) {
  const several = item.summaries.length > 1;
  return item.summaries.map(({ id, name, summary, keywords }) => (
    <div
      key={id}
      className="flex flex-col gap-4 border-slate-200 px-4 py-5 not-last:border-b sm:px-5"
    >
      {several && name && (
        <h4 className="text-base leading-6 font-semibold text-gray-750 [overflow-wrap:anywhere]">
          {name}
        </h4>
      )}
      {summary && (
        <FoldedText
          text={summary}
          markdown
          lines={6}
          about="summary"
          className="max-w-[75ch] text-base leading-6 text-gray-750"
        />
      )}
      {keywords.length > 0 && (
        <dl className="flex min-w-0 flex-col gap-1.5">
          <dt className="text-sm leading-5 text-gray-650">Keywords</dt>
          <dd className="min-w-0">
            <FoldedChipList items={keywords} label="Keywords" lines={2} />
          </dd>
        </dl>
      )}
    </div>
  ));
}

/** One selected file, Excel sheet or database table with its tabs. */
export default function ContentCard({
  datasetId,
  item,
  showFormat,
  tab,
  onTabChange,
  download,
  principalId,
  canDownload,
  namedAbove = false,
  pickerNameCut = false,
}: ContentCardProps) {
  const id = useId();
  const [headingNameCut, setHeadingNameCut] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const nameCut = namedAbove ? pickerNameCut : headingNameCut;
  const showFullName = nameCut && nameOpen;
  const tabular =
    item.entry?.data.type === "tabular" ? item.entry.data : undefined;
  // The Download button's evidence: an explicit grant and a known principal.
  const allowed = canDownload && !!item.downloadId && !!principalId;
  // A PDF or JSON preview fetches the original bytes, so it needs that
  // evidence too, and is never requested over the cap or at an unknown
  // size (DD-22). The profile's own samples need neither.
  const fetchesOriginal =
    item.entry?.data.type === "pdf" || item.entry?.data.type === "json";
  const previewBlocked = fetchesOriginal && (!allowed || !!item.previewLimit);
  const preview = useFilePreviewContent(
    datasetId,
    previewBlocked ? undefined : item.entry,
    download,
  );
  // Hidden columns belong to one selection, even if the card is reused.
  const [chosen, setChosen] = useState<{
    item: DatasetContentItem;
    columns: FileColumn[];
  } | null>(null);
  const columns =
    chosen?.item === item ? chosen.columns : (tabular?.columns ?? []);
  const setColumns = (next: FileColumn[]) => setChosen({ item, columns: next });
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [extended, setExtended] = useState(false);
  const original = useOriginalFileDownload(
    {
      datasetId,
      fileId: item.downloadId,
      filename: item.downloadName ?? item.name,
      principalId: principalId ?? null,
      allowed,
    },
    download,
  );
  const downloading = original.status === "pending";
  const startDownload = allowed ? () => void original.start() : undefined;

  const tabs = tabsOf(item);
  // A tab this selection lacks falls back to its first one.
  const current = tabs.includes(tab) ? tab : tabs[0];
  const dataTab: FilePreviewTab = current === "summary" ? "preview" : current;
  const facts = [
    showFormat && item.format,
    item.size,
    item.rows !== undefined && count(item.rows, "row"),
    item.columns !== undefined && count(item.columns, "column"),
  ].filter(Boolean);
  const canExpand = !!tabular && tabular.rows.length > 0;

  const panel = (() => {
    if (current === "summary") return <SummaryPanel item={item} />;
    if (tabular) {
      if (dataTab === "statistics")
        return (
          <StatisticsTab
            statistics={tabular.statistics}
            columns={columns}
            totalRows={tabular.totalRows}
            totalMissingPercentage={tabular.totalMissingPercentage}
          />
        );
      if (dataTab === "dataQuality")
        return (
          <DataQualityTab dataQuality={tabular.dataQuality} columns={columns} />
        );
      return (
        <FilePreviewTable
          columns={columns}
          rows={tabular.rows}
          totalRows={tabular.totalRows}
          statistics={tabular.statistics}
          onShowColumnsClick={() => setColumnsOpen(true)}
        />
      );
    }
    if (item.ambiguous)
      return (
        <StateMessage>
          {
            "The profile gives this file's ID to more than one file, so it can't be previewed or downloaded"
          }
        </StateMessage>
      );
    if (!item.entry)
      return <StateMessage>{`No preview for this ${item.kind}`}</StateMessage>;
    if (item.previewLimit) {
      const action = startDownload && (
        <Button
          variant="outline"
          size="sm"
          className="max-lg:h-11"
          onClick={startDownload}
        >
          Download
        </Button>
      );
      return (
        <StateMessage action={action}>
          {item.previewLimit === "tooLarge"
            ? "File too large to preview"
            : "File size unknown, so it is not previewed"}
        </StateMessage>
      );
    }
    if (previewBlocked)
      return (
        <StateMessage>Previewing this file needs download access.</StateMessage>
      );
    if (preview.status === "loading")
      return (
        <div
          role="status"
          aria-busy="true"
          className="m-4 h-64 animate-pulse rounded-lg bg-slate-100 p-4 text-sm text-gray-650 motion-reduce:animate-none"
        >
          Loading preview...
        </div>
      );
    if (preview.status === "error")
      return (
        <StateMessage
          action={
            <Button
              variant="outline"
              size="sm"
              className="max-lg:h-11"
              onClick={preview.retry}
            >
              Try again
            </Button>
          }
        >
          <ErrorMessage error={preview.error} />
        </StateMessage>
      );
    if (preview.data.type === "pdf")
      return <PdfFilePreview data={preview.data} onDownload={startDownload} />;
    if (preview.data.type === "json")
      return <JsonFilePreview data={preview.data} />;
    return null;
  })();

  return (
    <article
      aria-labelledby={`${id}-name`}
      className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white"
    >
      <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
        <ContentIcon
          kind={item.kind}
          format={item.format}
          className="hidden text-icon sm:block"
        />
        <div className="min-w-0 flex-1">
          <h3
            id={`${id}-name`}
            className={cn(
              "text-base leading-6 font-semibold text-gray-750",
              namedAbove && !showFullName && "@max-4xl/contents:sr-only",
            )}
          >
            <ShortenedName
              name={item.name}
              onCutChange={namedAbove ? undefined : setHeadingNameCut}
              // Keep measuring the available width while the full name is open.
              className={
                showFullName
                  ? "@max-4xl/contents:invisible @max-4xl/contents:h-0 @max-4xl/contents:overflow-hidden"
                  : undefined
              }
            />
            {showFullName && (
              <span className="[overflow-wrap:anywhere] @4xl/contents:hidden">
                {item.name}
              </span>
            )}
          </h3>
          {item.parentName && (
            <div className="flex min-w-0 gap-1 text-sm leading-5 text-gray-650">
              <span className="shrink-0">In</span>
              <ShortenedName name={item.parentName} className="flex-1" />
            </div>
          )}
          {(facts.length > 0 || nameCut) && (
            <div className="flex flex-wrap items-center gap-x-3 text-sm leading-5 text-gray-650">
              {facts.length > 0 && <p>{facts.join(" · ")}</p>}
              {nameCut && (
                <button
                  type="button"
                  aria-expanded={showFullName}
                  aria-controls={`${id}-name`}
                  onClick={() => setNameOpen(!nameOpen)}
                  className={cn(
                    foldToggleClass,
                    // The touch area grows to 44 px without making the facts line taller.
                    "rounded-sm font-medium underline underline-offset-4 hover:opacity-80 max-lg:after:-inset-y-3 @4xl/contents:hidden",
                  )}
                >
                  {showFullName ? "Hide name" : "Full name"}
                </button>
              )}
            </div>
          )}
          {original.error && (
            <p role="alert" className="mt-1 text-sm text-red-550">
              <ErrorMessage error={original.error} />
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          {startDownload && (
            <Button
              variant="outline"
              size="sm"
              aria-label={downloading ? "Downloading file" : "Download file"}
              disabled={downloading}
              className="gap-1.5 max-lg:h-11 max-sm:w-11 max-sm:px-0"
              onClick={startDownload}
            >
              <Download aria-hidden="true" className="size-4" />
              <span className="hidden sm:inline">
                {downloading ? "Downloading..." : "Download"}
              </span>
            </Button>
          )}
          {canExpand && (
            <Button
              variant="outline"
              size="icon"
              aria-label="Expand preview"
              className="max-lg:size-11"
              onClick={() => setExtended(true)}
            >
              <Maximize2 aria-hidden="true" className="size-4" />
            </Button>
          )}
        </div>
      </header>

      {tabs.length > 1 && (
        <FilePreviewTabs
          idPrefix={id}
          tabs={tabs}
          hasQualityReport={tabular?.dataQuality.status === "available"}
          activeTab={current}
          onTabChange={onTabChange}
        />
      )}
      <div
        {...(tabs.length > 1 && {
          role: "tabpanel",
          id: `${id}-panel`,
          "aria-labelledby": `${id}-${current}`,
        })}
        className="min-w-0"
      >
        {panel}
      </div>

      {tabular && (
        <>
          <ShowColumnsModal
            isOpen={columnsOpen}
            columns={columns}
            onClose={() => setColumnsOpen(false)}
            onSave={setColumns}
          />
          <ExtendedFilePreviewModal
            isOpen={extended}
            fileData={tabular}
            activeTab={dataTab}
            columns={columns}
            onClose={() => setExtended(false)}
            onTabChange={onTabChange}
            onDownload={startDownload}
            downloadStatus={original.status}
            downloadError={original.error}
            onSaveColumns={setColumns}
          />
        </>
      )}
    </article>
  );
}
