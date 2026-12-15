const conversationsWithNewAnswer = new Set<string>();

export const chatNewAnswers = {
  markLatestAsNew(conversationId: string) {
    conversationsWithNewAnswer.add(conversationId);
  },
  isLatestNew(conversationId: string): boolean {
    return conversationsWithNewAnswer.has(conversationId);
  },
  settle(conversationId: string) {
    conversationsWithNewAnswer.delete(conversationId);
  },
};
