import { clearTabSelections } from "@/lib/chatSelection/tabSelections";
import {
  clearSessionRecord,
  getBrowserSessionStorage,
} from "@/lib/datasetOnboarding/recovery";
import { clearLanguageRun } from "@/lib/languageAnalysis/runStore";

export const clearSignedInSessionData = (): void => {
  clearTabSelections();
  clearLanguageRun();
  clearSessionRecord(getBrowserSessionStorage());
};
