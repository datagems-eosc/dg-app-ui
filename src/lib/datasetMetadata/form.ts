import { hasNonblankValue } from "@/lib/datasetOnboarding/form";
import {
  type FieldOfScienceCategory,
  fieldOfScienceCodes,
  fieldOfScienceNames,
} from "@/lib/fieldsOfScience";
import type {
  DatasetMetadata,
  DatasetMetadataUpdate,
  MetadataWorkflowFieldError,
} from "./gateway";
import { DATASET_TEXT_LIMITS } from "./limits";

export function editDraft(
  source: DatasetMetadata,
  vocabulary: readonly FieldOfScienceCategory[],
) {
  return {
    basicInfo: {
      title: source.name,
      headline: source.headline,
      description: source.description,
      keywords: source.keywords,
    },
    classification: {
      fieldsOfScience: fieldOfScienceCodes(source.fieldOfScience, vocabulary),
      collection: "",
      license: source.license,
      languages: source.language,
      countries: source.country,
    },
    additionalInfo: { sourceLink: source.url, referenceString: source.citeAs },
  };
}

type EditDraft = ReturnType<typeof editDraft>;
type FormErrors = {
  [Section in keyof EditDraft]: Partial<
    Record<keyof EditDraft[Section], string>
  >;
};

export const emptyFormErrors: FormErrors = {
  basicInfo: {},
  classification: {},
  additionalInfo: {},
};

export function metadataWorkflowFormErrors(
  issues: readonly MetadataWorkflowFieldError[],
): FormErrors {
  const byField = new Map(
    issues.map(({ field, message }) => [field.trim().toLowerCase(), message]),
  );
  return {
    basicInfo: {
      title: byField.get("name"),
      headline: byField.get("headline"),
      description: byField.get("description"),
      keywords: byField.get("keywords"),
    },
    classification: {
      fieldsOfScience: byField.get("fieldofscience"),
      license: byField.get("license"),
      languages: byField.get("language"),
      countries: byField.get("country"),
    },
    additionalInfo: {
      referenceString: byField.get("citeas"),
      sourceLink: byField.get("url"),
    },
  };
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

function sameValue(
  actual: string | string[] | undefined,
  expected: string | string[] | undefined,
): boolean {
  return Array.isArray(actual) && Array.isArray(expected)
    ? sameList(actual, expected)
    : actual === expected;
}

const isWebUrl = (value: string) => {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

export function prepareMetadataUpdate(
  source: DatasetMetadata,
  draft: EditDraft,
  vocabulary: readonly FieldOfScienceCategory[],
  current: DatasetMetadata,
): { errors: FormErrors; update?: DatasetMetadataUpdate; conflict?: boolean } {
  const { basicInfo, classification, additionalInfo } = draft;
  const errors: FormErrors = {
    basicInfo: {},
    classification: {},
    additionalInfo: {},
  };
  const originalCodes = fieldOfScienceCodes(source.fieldOfScience, vocabulary);
  const fieldsChanged = !sameList(
    classification.fieldsOfScience,
    originalCodes,
  );
  // Legacy values the editor can't display must survive edits to visible fields.
  const fieldOfScience = fieldsChanged
    ? [
        ...fieldOfScienceNames(classification.fieldsOfScience, vocabulary),
        ...current.fieldOfScience.filter(
          (value) => fieldOfScienceCodes([value], vocabulary).length === 0,
        ),
      ]
    : current.fieldOfScience;

  const headlineChanged = basicInfo.headline !== source.headline;
  const descriptionChanged = basicInfo.description !== source.description;
  const keywordsChanged = !sameList(basicInfo.keywords, source.keywords);
  const licenseChanged = classification.license !== source.license;
  const countryChanged = !sameList(classification.countries, source.country);
  const update: DatasetMetadataUpdate = {
    id: current.id,
    // The Gateway requires these fields even if only an optional field changed.
    // Take untouched values from the current record, not from the open draft.
    name:
      basicInfo.title === source.name ? current.name : basicInfo.title.trim(),
    headline: headlineChanged ? basicInfo.headline : current.headline,
    description: descriptionChanged
      ? basicInfo.description
      : current.description,
    keywords: keywordsChanged ? basicInfo.keywords : current.keywords,
    fieldOfScience,
    license: licenseChanged ? classification.license : current.license,
    datePublished: current.datePublished,
    ...(countryChanged ? { country: classification.countries } : {}),
    ...(!sameList(classification.languages, source.language)
      ? { language: classification.languages }
      : {}),
    ...(additionalInfo.sourceLink !== source.url
      ? { url: additionalInfo.sourceLink.trim() }
      : {}),
    ...(additionalInfo.referenceString !== source.citeAs
      ? { citeAs: additionalInfo.referenceString }
      : {}),
  };

  if (!update.name.trim()) errors.basicInfo.title = "Title is required";
  if (
    !update.headline.trim() ||
    (headlineChanged && update.headline.length > DATASET_TEXT_LIMITS.headline)
  ) {
    errors.basicInfo.headline = `Enter a headline of 1 to ${DATASET_TEXT_LIMITS.headline} characters`;
  }
  if (
    !update.description.trim() ||
    (descriptionChanged &&
      update.description.length > DATASET_TEXT_LIMITS.description)
  ) {
    errors.basicInfo.description = `Enter a description of 1 to ${DATASET_TEXT_LIMITS.description} characters`;
  }
  if (
    !hasNonblankValue(update.keywords) ||
    (keywordsChanged &&
      update.keywords.join(", ").length > DATASET_TEXT_LIMITS.keywords)
  ) {
    errors.basicInfo.keywords = `Enter keywords totalling up to ${DATASET_TEXT_LIMITS.keywords} characters`;
  }
  if (
    !hasNonblankValue(fieldOfScience) ||
    (fieldsChanged &&
      fieldOfScienceCodes(classification.fieldsOfScience, vocabulary).length !==
        classification.fieldsOfScience.length)
  ) {
    errors.classification.fieldsOfScience =
      "Select at least one field of science";
  }
  if (
    !update.license.trim() ||
    (licenseChanged && update.license === "custom")
  ) {
    errors.classification.license = "License is required";
  }
  if (countryChanged && classification.countries.length > 1) {
    errors.classification.countries = "Enter one country";
  }
  if (update.country?.length === 0 && current.country.length > 0) {
    errors.classification.countries = "Country can’t be cleared yet";
  }
  if (update.language?.length === 0 && current.language.length > 0) {
    errors.classification.languages = "Language can’t be cleared yet";
  }
  if (update.url === "" && current.url) {
    errors.additionalInfo.sourceLink = "Source link can’t be cleared yet";
  }
  if (update.citeAs?.trim() === "" && current.citeAs) {
    errors.additionalInfo.referenceString = "Citation can’t be cleared yet";
  }
  if (update.url && !isWebUrl(update.url)) {
    errors.additionalInfo.sourceLink = "Enter a valid HTTP or HTTPS URL";
  }
  if (
    update.citeAs !== undefined &&
    update.citeAs.length > DATASET_TEXT_LIMITS.citation
  ) {
    errors.additionalInfo.referenceString = `Enter a citation of up to ${DATASET_TEXT_LIMITS.citation} characters`;
  }
  if (
    !update.datePublished ||
    Object.values(errors).some((section) => Object.keys(section).length > 0)
  ) {
    return { errors };
  }

  // If both edits touch the same field, keep the draft and let the user compare
  // it with the current dataset instead of silently replacing the saved value.
  const conflict = (
    Object.keys(update) as (keyof DatasetMetadataUpdate)[]
  ).some(
    (field) =>
      field !== "id" &&
      !sameValue(current[field], source[field]) &&
      !sameValue(current[field], update[field]),
  );
  if (conflict) return { errors, conflict };

  return { errors, update };
}

export function matchesMetadataUpdate(
  source: DatasetMetadata,
  update: DatasetMetadataUpdate,
): boolean {
  return Object.entries(update).every(([key, expected]) => {
    if (key === "id")
      return source.id.toLowerCase() === update.id.toLowerCase();
    return sameValue(source[key as keyof DatasetMetadataUpdate], expected);
  });
}
