import type { Message } from "@/types/chat";

/**
 * For each answer, in conversation order, the datasets of the question just
 * before it: the datasets its SQL was generated from. An answer whose question
 * names no datasets has no entry.
 */
export function questionDatasetsByAnswer(
  messages: readonly Message[],
): Map<string, string[]> {
  const byAnswer = new Map<string, string[]>();
  let question: string[] | undefined;
  for (const message of messages) {
    if (message.type === "user") {
      question = message.datasetIds?.length ? message.datasetIds : undefined;
    } else if (question) {
      byAnswer.set(message.id, question);
    }
  }
  return byAnswer;
}
