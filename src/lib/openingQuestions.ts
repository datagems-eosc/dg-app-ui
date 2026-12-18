const questionByConversation = new Map<string, string>();

export const openingQuestions = {
  put(conversationId: string, question: string) {
    questionByConversation.set(conversationId, question);
  },
  consume(conversationId: string): string | undefined {
    const question = questionByConversation.get(conversationId);
    questionByConversation.delete(conversationId);
    return question;
  },
};
