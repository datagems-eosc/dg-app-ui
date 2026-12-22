import { clearTabSelections } from "@/lib/chatSelection/tabSelections";
import {
  clearSessionRecord,
  getBrowserSessionStorage,
} from "@/lib/datasetOnboarding/recovery";
import { clearLanguageRun } from "@/lib/languageAnalysis/runStore";
import { clearVocabularyCache } from "@/lib/vocabularyService";

export const clearSignedInSessionData = (): void => {
  clearVocabularyCache();
  clearTabSelections();
  clearLanguageRun();
  clearSessionRecord(getBrowserSessionStorage());
};
