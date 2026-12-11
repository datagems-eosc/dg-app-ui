"use client";

import { FeatureEmptyState } from "@ui/FeatureEmptyState";
import { NoData } from "@ui/NoData";
import { Dropdown, DropdownItem } from "flowbite-react";
import { ArrowLeft, Download, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { saveOriginalFile } from "@/lib/fileDownload";
import {
  type AnalysisFileFormat,
  analysisFile,
} from "@/lib/languageAnalysis/export";
import {
  type AnalysisPanels,
  type SentimentData,
  toAnalysisPanels,
} from "@/lib/languageAnalysis/panels";
import {
  INVALID_JSON_DIAGNOSTIC,
  type Passage,
  parseLinguisticFeatures,
  type UnrecognizedDiagnostic,
} from "@/lib/languageAnalysis/parse";
import type { AnalysisComponents } from "@/lib/languageAnalysis/runStore";
import { logWarn } from "@/lib/logger";
import { useLanguageRun } from "../LanguageRunProvider";

interface AnalysisState extends AnalysisPanels {
  features: AnalysisComponents;
  passages: Passage[];
}

const ROUND_BUTTON_CLASS =
  "inline-flex items-center justify-center bg-white border border-[#cad5e2] text-[#314158] w-10 h-10 rounded-[40px] shadow-[0px_1px_0.5px_rgba(213,218,227,0.3)] disabled:opacity-50 disabled:cursor-not-allowed";

function DownloadMenu({
  onDownload,
  disabled,
}: {
  onDownload: (format: AnalysisFileFormat) => void;
  disabled: boolean;
}) {
  return (
    <Dropdown
      label=""
      placement="bottom-end"
      renderTrigger={() => (
        <button
          type="button"
          aria-label="Download analysis"
          disabled={disabled}
          className={ROUND_BUTTON_CLASS}
        >
          <Download size={16} />
        </button>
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

const reportUnreadable = (diagnostic: UnrecognizedDiagnostic) => {
  // Schema keys, a count of other keys and the value type: never response text.
  logWarn("[language-analysis] Unrecognized linguistic-features response", {
    ...diagnostic,
  });
};

function DonutChart({ data }: { data: SentimentData }) {
  const total = data.positive + data.neutral + data.negative || 1;
  const r = 60;
  const cx = 80;
  const cy = 80;
  const circumference = 2 * Math.PI * r;

  const segments = [
    { value: data.positive, color: "#2b7fff" },
    { value: data.neutral, color: "#94a3b8" },
    { value: data.negative, color: "#f54900" },
  ];

  let cumulative = 0;
  const arcs = segments.map((seg) => {
    const offset = (1 - cumulative / total) * circumference;
    const dasharray = (seg.value / total) * circumference;
    cumulative += seg.value;
    return { ...seg, offset, dasharray };
  });

  const dominantPct = Math.round((data.positive / total) * 100);

  return (
    <svg width="160" height="160" viewBox="0 0 160 160">
      {arcs.map((arc, i) => (
        <circle
          key={i}
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={arc.color}
          strokeWidth="24"
          strokeDasharray={`${arc.dasharray} ${circumference - arc.dasharray}`}
          strokeDashoffset={arc.offset}
          transform={`rotate(-90 ${cx} ${cy})`}
        />
      ))}
      <circle cx={cx} cy={cy} r={48} fill="white" />
      <text
        x={cx}
        y={cy - 6}
        textAnchor="middle"
        fontSize="18"
        fontWeight="600"
        fill="#314158"
      >
        {dominantPct}%
      </text>
      <text x={cx} y={cy + 12} textAnchor="middle" fontSize="11" fill="#5b708f">
        Positive
      </text>
    </svg>
  );
}

export default function LanguageAnalysisPage() {
  const router = useRouter();
  const [state, setState] = useState<AnalysisState | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [query, setQuery] = useState("");

  const { status, run, markAnalysisSeen } = useLanguageRun();

  useEffect(() => {
    if (run) markAnalysisSeen();
  }, [run, markAnalysisSeen]);

  useEffect(() => {
    if (status !== "run" || !run) {
      setState(null);
      setQuery("");
      setUnreadable(status === "unreadable");
      if (status === "none") router.replace("/use-case/language/question");
      if (status === "unreadable") reportUnreadable(INVALID_JSON_DIAGNOSTIC);
      return;
    }
    setQuery(run.query);
    const outcome = parseLinguisticFeatures(run.result);
    if (outcome.kind === "unrecognized") {
      reportUnreadable(outcome.diagnostic);
      setState(null);
      setUnreadable(true);
      return;
    }
    setUnreadable(false);
    setState({
      features: run.features,
      passages: outcome.result.passages,
      ...toAnalysisPanels(outcome.result),
    });
  }, [status, run]);

  const download = (format: AnalysisFileFormat) => {
    if (!state) return;
    const file = analysisFile(
      {
        query,
        components: state.features,
        passages: state.passages,
        exportedAt: new Date(),
      },
      format,
    );
    saveOriginalFile(new Blob([file.content], { type: file.type }), file.name);
  };

  const showTermFreq = state?.features.termFrequency ?? true;
  const showSentiment = state?.features.sentimentProfile ?? true;
  const showCollocations = state?.features.collocations ?? true;

  const termFreqData = state?.termFreqData ?? [];
  const sentimentData = state?.sentimentData ?? null;
  const collocationData = state?.collocationData ?? [];
  const retrievedTexts = state?.retrievedTexts ?? [];

  return (
    <div className="flex justify-center px-5 py-10">
      <div className="flex flex-col gap-8 w-full max-w-[900px]">
        {/* Top nav */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.back()}
            className="inline-flex items-center gap-2 bg-white border border-[#cad5e2] text-[#314158] text-[14px] font-medium leading-[1.5] px-4 h-10 rounded-[40px] shadow-[0px_1px_0.5px_rgba(213,218,227,0.3)]"
          >
            <ArrowLeft size={16} />
            Back
          </button>
          <DownloadMenu
            onDownload={download}
            disabled={!state?.passages.length}
          />
        </div>

        {/* Title */}
        <div className="flex flex-col gap-2">
          <h1 className="text-[32px] font-semibold text-[#314158] leading-[1.4]">
            Analysis Workspace
          </h1>
          {query && (
            <p className="text-[20px] font-normal text-[#5b708f] leading-[1.4]">
              {query}
            </p>
          )}
          {!query && (
            <p className="text-[20px] font-normal text-[#5b708f] leading-[1.4]">
              Feature extraction, concept tracking and document grouping
            </p>
          )}
        </div>

        {unreadable && (
          <div
            role="alert"
            className="bg-white border border-[#e2e8f0] rounded-2xl p-5"
          >
            <NoData
              icon={TriangleAlert}
              title="We could not read this analysis"
              description="The analysis service returned a response this page does not recognize. Run the question again; if it keeps happening, report it to the DataGEMS team."
            />
          </div>
        )}

        {/* Term Frequency */}
        {state && showTermFreq && (
          <div className="bg-white border border-[#e2e8f0] rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="text-[20px] font-semibold text-[#1d293d] leading-[1.4]">
                Term Frequency
              </h2>
              <p className="text-[14px] font-normal text-[#5b708f] leading-[1.5]">
                Most frequent tokens across selected documents
              </p>
            </div>
            {termFreqData.length > 0 ? (
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[#e2e8f0]">
                    <th className="text-left text-[12px] font-medium text-[#8095ad] pb-3 w-10">
                      #
                    </th>
                    <th className="text-left text-[12px] font-medium text-[#8095ad] pb-3">
                      Token
                    </th>
                    <th className="text-right text-[12px] font-medium text-[#8095ad] pb-3">
                      Frequency
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e2e8f0]">
                  {termFreqData.map((row, i) => (
                    <tr key={row.token}>
                      <td className="py-3 text-[14px] text-[#8095ad]">
                        {i + 1}
                      </td>
                      <td className="py-3 text-[14px] font-medium text-[#314158]">
                        {row.token}
                      </td>
                      <td className="py-3 text-[14px] text-[#314158] text-right">
                        {row.frequency.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <FeatureEmptyState />
            )}
          </div>
        )}

        {/* Sentiment Profile */}
        {state && showSentiment && (
          <div className="bg-white border border-[#e2e8f0] rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <h2 className="text-[20px] font-semibold text-[#1d293d] leading-[1.4] flex-1">
                Sentiment Profile
              </h2>
              {sentimentData && sentimentData.totalDocs > 0 && (
                <span className="inline-flex items-center px-3 h-6 rounded-full bg-[#f1f5f9] text-[12px] font-medium text-[#5b708f]">
                  {sentimentData.totalDocs.toLocaleString()} docs
                </span>
              )}
            </div>
            {sentimentData && sentimentData.totalDocs > 0 ? (
              <div className="flex items-center gap-8">
                <DonutChart data={sentimentData} />
                <div className="flex flex-col gap-3 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-[#2b7fff] shrink-0" />
                    <span className="flex-1 text-[14px] text-[#314158]">
                      Positive
                    </span>
                    <span className="text-[14px] font-medium text-[#314158]">
                      {Math.round(sentimentData.positive)}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-[#94a3b8] shrink-0" />
                    <span className="flex-1 text-[14px] text-[#314158]">
                      Neutral
                    </span>
                    <span className="text-[14px] font-medium text-[#314158]">
                      {Math.round(sentimentData.neutral)}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-[#f54900] shrink-0" />
                    <span className="flex-1 text-[14px] text-[#314158]">
                      Negative
                    </span>
                    <span className="text-[14px] font-medium text-[#314158]">
                      {Math.round(sentimentData.negative)}%
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-3">
                  <div className="bg-[#f8fafc] border border-[#e2e8f0] rounded-xl p-4 flex flex-col gap-1">
                    <span className="text-[24px] font-semibold text-[#314158]">
                      {sentimentData.avgSentiment >= 0 ? "+" : ""}
                      {sentimentData.avgSentiment.toFixed(3)}
                    </span>
                    <span className="text-[12px] font-normal text-[#5b708f]">
                      avg sentiment
                    </span>
                  </div>
                  <div className="bg-[#f8fafc] border border-[#e2e8f0] rounded-xl p-4 flex flex-col gap-1">
                    <span className="text-[24px] font-semibold text-[#314158]">
                      {sentimentData.confidence.toFixed(3)}
                    </span>
                    <span className="text-[12px] font-normal text-[#5b708f]">
                      confidence score
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <FeatureEmptyState />
            )}
          </div>
        )}

        {/* Collocations */}
        {state && showCollocations && (
          <div className="bg-white border border-[#e2e8f0] rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="text-[20px] font-semibold text-[#1d293d] leading-[1.4]">
                Collocations
              </h2>
              <p className="text-[14px] font-normal text-[#5b708f] leading-[1.5]">
                Statistically significant word pairs by pointwise mutual
                information
              </p>
            </div>
            {collocationData.length > 0 ? (
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[#e2e8f0]">
                    <th className="text-left text-[12px] font-medium text-[#8095ad] pb-3 w-10">
                      #
                    </th>
                    <th className="text-left text-[12px] font-medium text-[#8095ad] pb-3">
                      Bigram
                    </th>
                    <th className="text-right text-[12px] font-medium text-[#8095ad] pb-3">
                      Frequency
                    </th>
                    <th className="text-right text-[12px] font-medium text-[#8095ad] pb-3">
                      PMI
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e2e8f0]">
                  {collocationData.map((row, i) => (
                    <tr key={row.bigram}>
                      <td className="py-3 text-[14px] text-[#8095ad]">
                        {i + 1}
                      </td>
                      <td className="py-3 text-[14px] font-medium text-[#314158]">
                        {row.bigram}
                      </td>
                      <td className="py-3 text-[14px] text-[#314158] text-right">
                        {row.frequency}
                      </td>
                      <td className="py-3 text-[14px] text-[#314158] text-right">
                        {row.pmi.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <FeatureEmptyState />
            )}
          </div>
        )}

        {/* Retrieved Texts */}
        {state && (
          <div className="bg-white border border-[#e2e8f0] rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="text-[20px] font-semibold text-[#1d293d] leading-[1.4]">
                Retrieved Texts
              </h2>
              <p className="text-[14px] font-normal text-[#5b708f] leading-[1.5]">
                Shows the top 10 texts retrieved based on their similarity to
                the user&apos;s question. The total number of retrieved
                documents may be higher, and the features above were calculated
                using all retrieved documents.
              </p>
            </div>
            {retrievedTexts.length > 0 ? (
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[#e2e8f0]">
                    <th className="text-left text-[12px] font-medium text-[#8095ad] pb-3 w-10">
                      #
                    </th>
                    <th className="text-left text-[12px] font-medium text-[#8095ad] pb-3">
                      Text
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e2e8f0]">
                  {retrievedTexts.map((row, i) => (
                    <tr key={i}>
                      <td className="py-3 text-[14px] text-[#8095ad] align-top">
                        {i + 1}
                      </td>
                      <td className="py-3 text-[14px] font-medium text-[#314158]">
                        {row.content}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <FeatureEmptyState />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
