"use client";

import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import DGIcon from "@/components/ui/chat/DGIcon";
import { WorkingStatus } from "@/components/ui/WorkingStatus";
import { useFeatureFlags } from "@/contexts/FeatureFlagsContext";
import { useApi } from "@/hooks/useApi";
import { ApiErrorMessage } from "@/lib/apiErrors";
import {
  GatewayError,
  GatewayErrorKind,
  withReference,
} from "@/lib/gatewayError";
import { useLanguageRun } from "../LanguageRunProvider";

const ANALYSIS_STATUS_MESSAGES = [
  "Finding passages for your question",
  "Measuring the features",
] as const;

/**
 * The analysis service's own text for an unanswerable question is technical
 * ("No valid RAG results were provided."), so this page always shows the
 * rephrase copy for it, with the reference. Other Gateway failures keep their
 * classified copy, and messages the UI wrote itself (a missing session token)
 * stay as they are; anything else gets fixed copy, never its own text.
 */
const UI_MESSAGES: ReadonlySet<string> = new Set(
  Object.values(ApiErrorMessage),
);

const analysisErrorMessage = (err: unknown): string => {
  if (!(err instanceof GatewayError)) {
    return err instanceof Error && UI_MESSAGES.has(err.message)
      ? err.message
      : ApiErrorMessage.ANALYSIS_FAILED;
  }
  return err.kind === GatewayErrorKind.Unanswerable
    ? withReference(ApiErrorMessage.GATEWAY_UNANSWERABLE, err.correlationId)
    : err.message;
};

function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onChange}
      className={`flex items-center p-[2px] w-[28px] h-[16px] rounded-full transition-colors shrink-0 ${
        checked ? "bg-[#052f4a] justify-end" : "bg-[#e2e8f0] justify-start"
      }`}
    >
      <span className="w-[12px] h-[12px] bg-white rounded-full shadow-[0px_0.6px_0.6px_0px_rgba(213,218,227,0.3)]" />
    </button>
  );
}

export default function LanguageQuestionPage() {
  const router = useRouter();
  const api = useApi();
  const { running, startRun, finishRun, failRun, markAnalysisSeen } =
    useLanguageRun();
  const { flags, datasetIds } = useFeatureFlags();

  const pinnedDatasetId =
    flags.pinnedDatasetLanguage && datasetIds.pinnedDatasetLanguage
      ? datasetIds.pinnedDatasetLanguage
      : null;
  const [movingToAnalysis, setMovingToAnalysis] = useState(false);
  const onPage = useRef(true);
  const isSubmitting = running || movingToAnalysis;

  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);

  const [question, setQuestion] = useState("");
  const [submittedQuestion, setSubmittedQuestion] = useState("");
  const [phase, setPhase] = useState<"input" | "analysis">("input");
  const [termFrequency, setTermFrequency] = useState(true);
  const [sentimentProfile, setSentimentProfile] = useState(true);
  const [collocations, setCollocations] = useState(true);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const startButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (submitError && !isSubmitting) startButton.current?.focus();
  }, [submitError, isSubmitting]);

  const handleSubmit = () => {
    if (!question.trim()) return;
    setSubmitError(null);
    setSubmittedQuestion(question.trim());
    setPhase("analysis");
  };

  const fetchLanguageDatasetIds = async (): Promise<string[]> => {
    const data = await api.queryDatasets({
      project: { fields: ["id", "collections.id", "collections.name"] },
      page: { Offset: 0, Size: 100 },
      Order: { Items: ["+code"] },
      Metadata: { CountAll: true },
    });
    const items: unknown[] = Array.isArray(data.items) ? data.items : [];
    return items
      .filter(
        (d): d is Record<string, unknown> =>
          typeof d === "object" && d !== null,
      )
      .filter((d) =>
        (Array.isArray(d.collections) ? d.collections : []).some(
          (c: any) =>
            String(c?.name ?? "")
              .toLowerCase()
              .trim() === "language",
        ),
      )
      .map((d) => String(d.id))
      .filter(Boolean);
  };

  const handleStartAnalysis = async () => {
    setSubmitError(null);
    const ticket = startRun();
    try {
      const datasetIds = pinnedDatasetId
        ? [pinnedDatasetId]
        : await fetchLanguageDatasetIds();
      const result = await api.getLinguisticFeatures({
        DatasetIds: datasetIds,
        Query: submittedQuestion,
      });
      const saved = finishRun(ticket, {
        query: submittedQuestion,
        features: { termFrequency, sentimentProfile, collocations },
        result,
      });
      if (!saved) {
        setSubmitError(ApiErrorMessage.ANALYSIS_FAILED);
      } else if (onPage.current) {
        markAnalysisSeen();
        setMovingToAnalysis(true);
        router.push("/use-case/language/analysis");
      }
    } catch (err) {
      failRun(ticket);
      setSubmitError(analysisErrorMessage(err));
    }
  };

  if (phase === "analysis") {
    return (
      <div className="flex items-center justify-center flex-1 px-5 py-10 min-h-[calc(100vh-56px-56px)]">
        <div className="flex flex-col gap-8 items-center w-full max-w-[900px]">
          {/* Header */}
          <div className="flex flex-col gap-2 items-center w-full">
            <DGIcon />
            <h1 className="text-[24px] font-semibold text-[#314158] leading-[1.4] text-center">
              {submittedQuestion}
            </h1>
          </div>

          {/* Analysis components card */}
          <div className="bg-white border border-[#e2e8f0] rounded-2xl p-5 flex flex-col gap-4 w-full">
            <h2 className="text-[20px] font-semibold text-[#1d293d] leading-[1.4]">
              Select analysis components
            </h2>
            <div className="flex flex-col divide-y divide-[#e2e8f0]">
              <div className="flex items-center gap-4 h-10">
                <span className="flex-1 text-[16px] font-normal text-[#314158] leading-[1.5]">
                  Term frequency
                </span>
                <Toggle
                  checked={termFrequency}
                  onChange={() => setTermFrequency((v) => !v)}
                />
              </div>
              <div className="flex items-center gap-4 h-10">
                <span className="flex-1 text-[16px] font-normal text-[#314158] leading-[1.5]">
                  Sentiment profile
                </span>
                <Toggle
                  checked={sentimentProfile}
                  onChange={() => setSentimentProfile((v) => !v)}
                />
              </div>
              <div className="flex items-center gap-4 h-10">
                <span className="flex-1 text-[16px] font-normal text-[#314158] leading-[1.5]">
                  Collocations
                </span>
                <Toggle
                  checked={collocations}
                  onChange={() => setCollocations((v) => !v)}
                />
              </div>
            </div>
          </div>

          {submitError && (
            <p role="alert" className="text-[14px] text-red-600 text-center">
              {submitError}
            </p>
          )}

          {isSubmitting ? (
            <div className="flex items-center justify-center w-full h-10">
              <WorkingStatus messages={ANALYSIS_STATUS_MESSAGES} />
            </div>
          ) : (
            <div className="flex items-center justify-between w-full">
              <button
                type="button"
                onClick={() => setPhase("input")}
                className="inline-flex items-center gap-2 bg-white border border-[#cad5e2] text-[#314158] text-[14px] font-medium leading-[1.5] px-4 h-10 rounded-[40px] shadow-[0px_1px_0.5px_rgba(213,218,227,0.3)]"
              >
                <ArrowLeft size={16} />
                Back
              </button>
              <button
                ref={startButton}
                type="button"
                onClick={handleStartAnalysis}
                className="inline-flex items-center gap-2 bg-[#052f4a] text-white text-[14px] font-medium leading-[1.5] px-4 h-10 rounded-[40px] shadow-[0px_1px_0.5px_rgba(213,218,227,0.3)]"
              >
                Start Analysis
                <ArrowRight size={16} />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center flex-1 px-5 min-h-[calc(100vh-56px-56px)]">
      <div className="flex flex-col gap-8 items-center w-full max-w-[900px]">
        {/* Header */}
        <div className="flex flex-col gap-2 items-center text-center">
          <DGIcon />
          <h1 className="text-[32px] font-semibold text-[#314158] leading-[1.4]">
            Start your research
          </h1>
          <p className="text-[20px] font-normal text-[#566b88] leading-[1.4] max-w-[592px]">
            Ask a natural language question to explore linguistic trends and
            concepts across datasets.
          </p>
        </div>

        {/* Input box */}
        <div className="relative bg-white border border-[#e2e8f0] rounded-2xl w-full h-[155px] shadow-[0px_0px_0px_4px_rgba(202,213,226,0.25),0px_5px_8px_0px_rgba(144,156,178,0.1)] overflow-hidden">
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question..."
            className="w-full h-full resize-none p-[18px] pr-[60px] text-[16px] font-normal text-[#314158] leading-[1.5] placeholder:text-[#8095ad] outline-none bg-transparent"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
          />
          <button
            type="button"
            onClick={handleSubmit}
            className="absolute right-[10px] bottom-[10px] bg-[#052f4a] text-white p-2 rounded-[40px] flex items-center justify-center"
          >
            <ArrowUpRight size={24} />
          </button>
        </div>
      </div>
    </div>
  );
}
