import {
  clearSessionRecord,
  getBrowserSessionStorage,
} from "@/lib/datasetOnboarding/recovery";
import { clearLanguageRun } from "@/lib/languageAnalysis/runStore";

export const clearSignedInSessionData = (): void => {
  clearLanguageRun();
  clearSessionRecord(getBrowserSessionStorage());
};
