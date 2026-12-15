import { clearConversationSelections } from "./conversationSelection";
import { forgetGlobalPermissions } from "./globalPermissions";
import { clearStoredHandovers } from "./handover";

export function clearTabSelections(): void {
  clearConversationSelections();
  clearStoredHandovers();
  forgetGlobalPermissions();
}
