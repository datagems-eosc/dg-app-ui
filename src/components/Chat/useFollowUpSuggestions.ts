"use client";

import { useEffect, useRef, useState } from "react";
import { UI_CONSTANTS } from "@/config/uiConstants";
import { useFeatureFlag } from "@/contexts/FeatureFlagsContext";
import type { useApi } from "@/hooks/useApi";
import { extractRecommendations } from "@/lib/messageUtils";
import { openingQuestions } from "@/lib/openingQuestions";
import type { Message } from "@/types/chat";

interface NewAnswer {
  conversationId: string;
  answerId: string;
  question: string;
}

type SuggestionState = Pick<
  Message,
  "recommendations" | "recommendationsLoading"
>;

export function useFollowUpSuggestions({
  api,
  conversationId,
  updateAnswer,
}: {
  api: Pick<ReturnType<typeof useApi>, "hasToken" | "getRecommendNextQueries">;
  conversationId: string | null | undefined;
  updateAnswer: (answerId: string, state: SuggestionState) => void;
}) {
  const enabled = useFeatureFlag("questionRecommendation");
  const [newAnswer, setNewAnswer] = useState<NewAnswer | null>(null);
  const openedWithRef = useRef<Omit<NewAnswer, "answerId"> | null>(null);

  useEffect(() => {
    if (!conversationId) return;
    const question = openingQuestions.consume(conversationId);
    if (question) openedWithRef.current = { conversationId, question };
  }, [conversationId]);

  useEffect(() => {
    if (!newAnswer) return;
    if (newAnswer.conversationId !== conversationId) {
      setNewAnswer(null);
      return;
    }
    if (!enabled || !api.hasToken) return;

    const { answerId, question } = newAnswer;
    const controller = new AbortController();
    const { signal } = controller;

    const loadSuggestions = async () => {
      const recommendations = await api
        .getRecommendNextQueries(question, { signal })
        .then((response) =>
          extractRecommendations(
            response,
            UI_CONSTANTS.CHAT_RECOMMENDATIONS_LIMIT,
          ),
        )
        .catch(() => []);
      if (signal.aborted) return;
      updateAnswer(answerId, {
        recommendations,
        recommendationsLoading: false,
      });
    };

    updateAnswer(answerId, { recommendationsLoading: true });
    void loadSuggestions();
    return () => {
      controller.abort();
      updateAnswer(answerId, { recommendationsLoading: false });
    };
  }, [newAnswer, conversationId]);

  const answerArrived = (answerId: string, question: string) => {
    openedWithRef.current = null;
    if (conversationId) setNewAnswer({ conversationId, answerId, question });
  };

  const historyOpened = (history: readonly Message[]) => {
    const openedWith = openedWithRef.current;
    const latestAnswer = history.findLast((message) => message.type === "ai");
    if (!latestAnswer || !openedWith) return;
    if (openedWith.conversationId !== conversationId) return;
    answerArrived(latestAnswer.id, openedWith.question);
  };

  return { answerArrived, answerStored: openingQuestions.put, historyOpened };
}
