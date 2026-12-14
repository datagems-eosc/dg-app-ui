"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useLanguageRun } from "../LanguageRunProvider";

export default function LanguageAnswerPage() {
  const router = useRouter();
  const { status } = useLanguageRun();

  useEffect(() => {
    if (status === "unknown") return;
    router.replace(
      status === "none"
        ? "/use-case/language/question"
        : "/use-case/language/analysis",
    );
  }, [status]);

  return null;
}
