import { clearConversationSelections } from "./conversationSelection";
import { clearStoredHandovers } from "./handover";

export function clearTabSelections(): void {
  clearConversationSelections();
  clearStoredHandovers();
}
