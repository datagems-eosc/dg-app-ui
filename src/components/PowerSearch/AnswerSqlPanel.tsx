"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/utils";
import { type PowerSearchValue, usePowerSearch } from "./PowerSearchContext";
import { SqlQueryRunner } from "./SqlQueryRunner";

interface AnswerSqlPanelProps {
  sql: string;
}

export function AnswerSqlPanel(props: AnswerSqlPanelProps) {
  const powerSearch = usePowerSearch();
  return powerSearch === null ? null : (
    <PowerSearchDisclosure {...props} powerSearch={powerSearch} />
  );
}

function PowerSearchDisclosure({
  sql,
  powerSearch,
}: AnswerSqlPanelProps & {
  powerSearch: PowerSearchValue;
}) {
  const [disclosure, setDisclosure] = useState<
    "unopened" | "expanded" | "collapsed"
  >("unopened");
  const expanded = disclosure === "expanded";
  const bodyId = useId();
  const granted = powerSearch.access.status === "granted";
  // Once shown, the panel stays while access is read again or lost, so the
  // user keeps the draft and learns why Run went away.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (granted) setShown(true);
  }, [granted]);

  if (!(granted || shown)) {
    return null;
  }

  return (
    <div className="mt-4 rounded-2xl border border-slate-350">
      <button
        type="button"
        onClick={() => setDisclosure(expanded ? "collapsed" : "expanded")}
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
      <div
        id={bodyId}
        hidden={!expanded}
        className="rounded-b-2xl border-t border-slate-350 bg-slate-75 px-4 py-4"
      >
        {disclosure !== "unopened" ? (
          <SqlQueryRunner
            sql={sql}
            datasetIds={powerSearch.datasetIds}
            gateway={powerSearch.gateway}
            access={powerSearch.access}
            onRefused={powerSearch.recheck}
          />
        ) : null}
      </div>
    </div>
  );
}
