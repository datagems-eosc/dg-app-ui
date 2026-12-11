"use client";

import {
  ChartColumn,
  CircleCheck,
  Database,
  House,
  MessageCircle,
  MessageSquareQuote,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLanguageRun } from "./LanguageRunProvider";
import { type LanguageTab, tabOffReason } from "./tabOffReason";

const ANALYSIS_HREF = "/use-case/language/analysis";

const TABS: ReadonlyArray<{
  id: LanguageTab;
  label: string;
  href: string;
  Icon: typeof House;
}> = [
  { id: "home", label: "Home", href: "/use-case/language/home", Icon: House },
  {
    id: "question",
    label: "Question",
    href: "/use-case/language/question",
    Icon: MessageCircle,
  },
  {
    id: "analysis",
    label: "Analysis",
    href: ANALYSIS_HREF,
    Icon: ChartColumn,
  },
  {
    id: "answer",
    label: "Answer",
    href: "/use-case/language/answer",
    Icon: MessageSquareQuote,
  },
  {
    id: "datasets",
    label: "Datasets",
    href: "/use-case/language/datasets",
    Icon: Database,
  },
];

const TAB_CLASS = "relative flex h-[55px] items-end justify-center shrink-0";

const TONES = {
  active: { icon: "text-[#2b7fff]", label: "text-[#314158]" },
  off: { icon: "text-[#cad5e2]", label: "text-[#90a1b9]" },
  idle: { icon: "text-[#5b708f]", label: "text-[#5b708f]" },
} as const;

export default function LanguageTabBar() {
  const pathname = usePathname();
  const { status, running, analysisReady } = useLanguageRun();
  const showAnalysisReady = analysisReady && pathname !== ANALYSIS_HREF;
  return (
    <nav
      aria-label="Language"
      className="bg-white border-b border-[#e2e8f0] flex h-14 items-start justify-center px-5 w-full shrink-0"
    >
      <div className="@container flex gap-4 items-center w-full max-w-[900px] min-w-0">
        <div className="flex flex-1 gap-4 items-center min-w-0 overflow-x-auto">
          {TABS.map(({ id, label, href, Icon }) => {
            const isActive = pathname === href;
            const offReason = tabOffReason(id, { status, running });
            const tone =
              TONES[isActive ? "active" : offReason ? "off" : "idle"];
            const content = (
              <>
                <div className="flex gap-1.5 items-center h-full justify-center px-2">
                  <Icon size={16} className={tone.icon} />
                  <span
                    className={`text-base font-medium leading-[1.5] whitespace-nowrap ${tone.label}`}
                  >
                    {label}
                  </span>
                </div>
                {isActive && (
                  <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#2b7fff] rounded-tl-sm rounded-tr-sm" />
                )}
              </>
            );
            if (offReason) {
              return (
                <span
                  key={href}
                  role="link"
                  aria-disabled="true"
                  aria-current={isActive ? "page" : undefined}
                  title={offReason}
                  className={`${TAB_CLASS} cursor-not-allowed`}
                >
                  {content}
                </span>
              );
            }
            return (
              <Link
                key={href}
                href={href}
                aria-current={isActive ? "page" : undefined}
                className={TAB_CLASS}
              >
                {content}
              </Link>
            );
          })}
        </div>
        <div role="status" className="flex h-[55px] shrink-0 items-center">
          {showAnalysisReady && (
            <span
              title="Analysis ready"
              className="inline-flex items-center gap-2 min-w-0"
            >
              <CircleCheck
                size={16}
                aria-hidden="true"
                className="text-green-600 shrink-0"
              />
              <span className="sr-only @min-[860px]:not-sr-only text-body-14-regular text-gray-650 whitespace-nowrap">
                Analysis ready
              </span>
            </span>
          )}
        </div>
      </div>
    </nav>
  );
}
