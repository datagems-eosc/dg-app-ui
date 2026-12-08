"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { useFeatureFlag } from "@/contexts/FeatureFlagsContext";
import { cn } from "@/lib/utils";
import { type PowerSearchValue, usePowerSearch } from "./PowerSearchContext";
import { SqlQueryRunner } from "./SqlQueryRunner";
import { useExpertModePreference } from "./useExpertModePreference";
import { usePowerSearchAccess } from "./usePowerSearchAccess";

/**
 * The answer's SQL, editable and runnable by a power user in Expert mode.
 * Tables are bound within, and access is checked on, the datasets the question
 * was asked about (`datasetIds`) plus the chat's current selection: the
 * service may write SQL over a dataset the question did not name, and the user
 * fixes that by selecting it.
 */
interface AnswerSqlPanelProps {
  sql: string;
  datasetIds?: readonly string[];
}

export function AnswerSqlPanel(props: AnswerSqlPanelProps) {
  const enabled = useFeatureFlag("expertMode");
  const powerSearch = usePowerSearch();
  if (!enabled || powerSearch === null) return null;

  return (
    <PrincipalAnswerSqlPanel
      key={powerSearch.principalId}
      {...props}
      powerSearch={powerSearch}
    />
  );
}

function PrincipalAnswerSqlPanel({
  sql,
  datasetIds,
  powerSearch,
}: AnswerSqlPanelProps & {
  powerSearch: PowerSearchValue;
}) {
  const expertMode = useExpertModePreference();
  const [expanded, setExpanded] = useState(false);
  const selection = powerSearch.datasetIds;
  const ids = useMemo(
    () => [...new Set([...(datasetIds ?? []), ...selection])],
    [datasetIds, selection],
  );
  const ownDatasets = ids.join(",") !== selection.join(",");
  const answerAccess = usePowerSearchAccess(powerSearch.gateway, ids, {
    enabled: expertMode && expanded && ownDatasets,
  });
  const bodyId = useId();
  const granted = powerSearch.access.status === "granted";
  // Once shown, the panel stays while access is read again or lost, so the
  // user keeps the draft and learns why Run went away.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (granted) setShown(true);
  }, [granted]);

  if (!expertMode || !(granted || shown)) {
    return null;
  }

  return (
    <div className="mt-4 rounded-2xl border border-slate-350">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-controls={bodyId}
        className="flex w-full items-center justify-between gap-4 rounded-2xl bg-white px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <span className="text-body-14-semibold text-slate-850">SQL query</span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-slate-700 transition-transform motion-reduce:transition-none",
            expanded && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>
      {expanded ? (
        <div
          id={bodyId}
          className="rounded-b-2xl border-t border-slate-350 bg-slate-25 px-4 py-4"
        >
          <SqlQueryRunner
            sql={sql}
            datasetIds={ids}
            selectedDatasetIds={selection}
            gateway={powerSearch.gateway}
            access={
              ownDatasets && powerSearch.access.status === "granted"
                ? answerAccess.access
                : powerSearch.access
            }
            onRefused={() => {
              powerSearch.recheck();
              if (ownDatasets) answerAccess.recheck();
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
