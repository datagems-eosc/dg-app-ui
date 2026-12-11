import { readablePrincipalId } from "@/lib/sessionPrincipal";

export const LANGUAGE_RUN_KEY = "language_analysis";

export const LANGUAGE_RUN_VERSION = 1;

export interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AnalysisComponents {
  termFrequency: boolean;
  sentimentProfile: boolean;
  collocations: boolean;
}

export interface LanguageRun {
  query: string;
  features: AnalysisComponents;
  result: unknown;
}

export type RunReadOutcome =
  | { kind: "none" }
  | { kind: "unreadable" }
  | { kind: "run"; run: LanguageRun };

const DEFAULT_COMPONENTS: AnalysisComponents = {
  termFrequency: true,
  sentimentProfile: true,
  collocations: true,
};

const attempt = <T>(operation: () => T, fallback: T): T => {
  try {
    return operation();
  } catch {
    return fallback;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const componentsOf = (value: unknown): AnalysisComponents => {
  if (!isRecord(value)) return DEFAULT_COMPONENTS;
  const pick = (key: keyof AnalysisComponents) =>
    typeof value[key] === "boolean" ? value[key] : DEFAULT_COMPONENTS[key];
  return {
    termFrequency: pick("termFrequency"),
    sentimentProfile: pick("sentimentProfile"),
    collocations: pick("collocations"),
  };
};

export const readRun = (
  storage: SessionStorageLike | null,
  principalId: string | null,
): RunReadOutcome => {
  if (!storage || readablePrincipalId(principalId) === null)
    return { kind: "none" };
  const stored = attempt(() => storage.getItem(LANGUAGE_RUN_KEY), null);
  if (stored === null) return { kind: "none" };
  let record: unknown;
  try {
    record = JSON.parse(stored);
  } catch {
    return { kind: "unreadable" };
  }
  if (
    !isRecord(record) ||
    record.version !== LANGUAGE_RUN_VERSION ||
    record.principalId !== principalId
  ) {
    clearRun(storage);
    return { kind: "none" };
  }
  return {
    kind: "run",
    run: {
      query: typeof record.query === "string" ? record.query : "",
      features: componentsOf(record.features),
      result: record.result,
    },
  };
};

export const saveRun = (
  storage: SessionStorageLike | null,
  principalId: string | null,
  run: LanguageRun,
): boolean => {
  if (!storage || readablePrincipalId(principalId) === null) return false;
  return attempt(() => {
    storage.setItem(
      LANGUAGE_RUN_KEY,
      JSON.stringify({ version: LANGUAGE_RUN_VERSION, principalId, ...run }),
    );
    return true;
  }, false);
};

export const clearRun = (storage: SessionStorageLike | null): void => {
  if (!storage) return;
  attempt(() => storage.removeItem(LANGUAGE_RUN_KEY), undefined);
};

export const getBrowserSessionStorage = (): SessionStorageLike | null =>
  attempt(
    () => (typeof window === "undefined" ? null : window.sessionStorage),
    null,
  );

export type RunTicket = number;

let latestTicket: RunTicket = 0;

export const beginRun = (): RunTicket => {
  latestTicket += 1;
  return latestTicket;
};

export const isCurrentRun = (ticket: RunTicket): boolean =>
  ticket === latestTicket;

export const invalidateRuns = (): void => {
  latestTicket += 1;
};

export const clearLanguageRun = (): void => {
  invalidateRuns();
  clearRun(getBrowserSessionStorage());
};
