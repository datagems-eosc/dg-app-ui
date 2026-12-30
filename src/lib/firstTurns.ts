import type { Message } from "@/types/chat";

export interface FirstTurn {
  conversationId: string;
  messages: Message[];
  datasetIds: string[];
  notice?: string;
}

let pending: FirstTurn | undefined;

export const firstTurns = {
  put(turn: FirstTurn) {
    pending = turn;
  },
  peek(conversationId: string): FirstTurn | undefined {
    return pending?.conversationId === conversationId ? pending : undefined;
  },
  clear() {
    pending = undefined;
  },
};
