import { hasNonblankValue } from "@/lib/datasetOnboarding/form";
import {
  type FieldOfScienceCategory,
  fieldOfScienceCodes,
  fieldOfScienceNames,
} from "@/lib/fieldsOfScience";
import type { DatasetMetadata, DatasetMetadataUpdate } from "./gateway";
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
  fields: readonly string[],
): FormErrors {
  const error = (field: string, label: string) =>
    fields.includes(field) ? `Check the ${label}.` : undefined;
  return {
    basicInfo: {
      title: error("name", "dataset title"),
      headline: error("headline", "headline"),
      description: error("description", "dataset description"),
      keywords: error("keywords", "keywords"),
    },
    classification: {
      fieldsOfScience: error("fieldofscience", "selected fields of science"),
      license: error("license", "license"),
      languages: error("language", "language codes"),
      countries: error("country", "country"),
    },
    additionalInfo: {
      referenceString: error("citeas", "citation"),
      sourceLink: error("url", "source URL"),
    },
  };
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

export function canRecoverFields(
  baseline: DatasetMetadata,
  update: DatasetMetadataUpdate,
  current: DatasetMetadata,
  vocabulary: readonly FieldOfScienceCategory[],
) {
  const before = baseline.fieldOfScience;
  const after = update.fieldOfScience;
  if (sameList(after, current.fieldOfScience)) return true;
  return [...before, ...after].every(
    (value) =>
      before.includes(value) === after.includes(value) ||
      fieldOfScienceCodes([value], vocabulary).length > 0,
  );
}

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
  const citationChanged = additionalInfo.referenceString !== source.citeAs;
  const update: DatasetMetadataUpdate = {
    id: current.id,
    name:
      basicInfo.title === source.name ? current.name : basicInfo.title.trim(),
    headline: headlineChanged ? basicInfo.headline : current.headline,
    description: descriptionChanged
      ? basicInfo.description
      : current.description,
    keywords: keywordsChanged ? basicInfo.keywords : current.keywords,
    fieldOfScience,
    license: licenseChanged ? classification.license : current.license,
    country: countryChanged ? classification.countries : current.country,
    language: sameList(classification.languages, source.language)
      ? current.language
      : classification.languages,
    url:
      additionalInfo.sourceLink === source.url
        ? current.url
        : additionalInfo.sourceLink.trim(),
    citeAs: citationChanged
      ? additionalInfo.referenceString.trim()
      : current.citeAs,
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
  if (update.country.length !== 1 || !update.country[0]?.trim()) {
    errors.classification.countries = "Enter one country";
  }
  if (update.url && !isWebUrl(update.url)) {
    errors.additionalInfo.sourceLink = "Enter a valid HTTP or HTTPS URL";
  }
  if (citationChanged && update.citeAs.length > DATASET_TEXT_LIMITS.citation) {
    errors.additionalInfo.referenceString = `Enter a citation of up to ${DATASET_TEXT_LIMITS.citation} characters`;
  }
  if (
    Object.values(errors).some((section) => Object.keys(section).length > 0)
  ) {
    return { errors };
  }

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
