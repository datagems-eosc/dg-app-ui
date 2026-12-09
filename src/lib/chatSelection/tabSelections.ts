import { clearConversationSelections } from "./conversationSelection";
import { clearStoredHandovers } from "./handover";

/**
 * Removes every chat selection this tab keeps (each conversation's live
 * selection and every stored hand-over list) on sign-out, so none reaches the
 * next user of the tab. Never throws.
 */
export function clearTabSelections(): void {
  clearConversationSelections();
  clearStoredHandovers();
}
