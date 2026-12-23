import { useCallback, useEffect, useRef, useState } from "react";
import { useApi } from "@/hooks/useApi";
import type { FieldOfScienceCategory } from "@/lib/fieldsOfScience";
import { logError } from "@/lib/logger";
import { loadFieldsOfScience, loadLicenses } from "@/lib/vocabularyService";

type LicenseOption = { value: string; label: string };
type Vocabulary = "fieldsOfScience" | "licenses";
type Status = "loading" | "loaded" | "failed";

const ALL: Vocabulary[] = ["fieldsOfScience", "licenses"];

/**
 * The fields-of-science and licence vocabularies for the dataset filters,
 * requested once per sign-in. A vocabulary that fails stays empty until
 * `retryFailed` asks for it again (the filter dialog does on opening).
 */
export function useDatasetVocabularies() {
  const { hasToken, sessionPrincipalId, getFieldsOfScience, getLicenses } =
    useApi();
  // The retry callback reads the current vocabulary readers when invoked.
  const calls = useRef({ getFieldsOfScience, getLicenses });
  calls.current = { getFieldsOfScience, getLicenses };
  const [fieldsOfScienceCategories, setFieldsOfScienceCategories] = useState<
    FieldOfScienceCategory[]
  >([]);
  const [licenses, setLicenses] = useState<LicenseOption[]>([]);
  const [status, setStatus] = useState<Record<Vocabulary, Status>>({
    fieldsOfScience: "loading",
    licenses: "loading",
  });

  const generation = useRef(0);
  const load = useCallback(
    (vocabularies: Vocabulary[]) => {
      const current = generation.current;
      for (const vocabulary of vocabularies) {
        const settle = (next: Status) => {
          if (generation.current !== current) return;
          setStatus((current) => ({ ...current, [vocabulary]: next }));
        };
        settle("loading");
        const request =
          vocabulary === "fieldsOfScience"
            ? loadFieldsOfScience(() =>
                calls.current.getFieldsOfScience(),
              ).then((categories) => {
                setFieldsOfScienceCategories(categories);
                return "loaded" as const;
              })
            : loadLicenses(
                () => calls.current.getLicenses(),
                sessionPrincipalId,
              ).then((options) => {
                if (generation.current === current) setLicenses(options);
                return options.length
                  ? ("loaded" as const)
                  : ("failed" as const);
              });
        request.then(settle, (reason: unknown) => {
          logError(`Failed to fetch ${vocabulary}`, reason);
          settle("failed");
        });
      }
    },
    [sessionPrincipalId],
  );

  useEffect(() => {
    setLicenses([]);
    if (hasToken) load(ALL);
    return () => {
      generation.current++;
    };
  }, [hasToken, load]);

  const retryFailed = useCallback(() => {
    const failed = ALL.filter((vocabulary) => status[vocabulary] === "failed");
    if (hasToken && failed.length > 0) load(failed);
  }, [hasToken, status, load]);

  return {
    fieldsOfScienceCategories,
    licenses,
    isLoadingFieldsOfScience: status.fieldsOfScience === "loading",
    isLoadingLicenses: status.licenses === "loading",
    retryFailed,
  };
}
