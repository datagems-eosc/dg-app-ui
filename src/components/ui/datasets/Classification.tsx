"use client";

import {
  Calculator,
  CloudSun,
  GraduationCap,
  Languages,
  Star,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { processLicenses } from "@/config/filterOptions";
import { useCollections } from "@/contexts/CollectionsContext";
import { useApi } from "@/hooks/useApi";
import type { FieldOfScienceCategory } from "@/lib/fieldsOfScience";
import { logError } from "@/lib/logger";
import { loadFieldsOfScience } from "@/lib/vocabularyService";
import HierarchicalDropdown from "../HierarchicalDropdown";
import { Input } from "../Input";
import { InlineNotice } from "../Notice";
import { Select } from "../Select";
import { KeywordInput } from "./KeywordInput";
import { LicenseCard } from "./LicenseCard";

interface ClassificationData {
  /** Selected fields of science as vocabulary codes. */
  fieldsOfScience: string[];
  collection: string;
  license: string;
  languages: string[];
  countries: string[];
}

interface ClassificationProps {
  data: ClassificationData;
  onChange: (data: ClassificationData) => void;
  errors: {
    fieldsOfScience?: string;
    collection?: string;
    license?: string;
    languages?: string;
    countries?: string;
  };
  /**
   * Whether the collection selector is offered. Defaults to `true`, so every
   * existing consumer keeps the section it has today.
   *
   * Dataset onboarding opts out: under revision 5 a new dataset is created
   * privately and collection assignment is a separate, later action, so
   * offering the control during upload would promise something the flow does
   * not do. Opting out hides the control only — `data.collection` is left
   * exactly as the caller passed it and is never cleared here.
   */
  showCollection?: boolean;
  /**
   * Whether Country is marked as required. Defaults to `false`, so existing
   * consumers keep an optional field. Presentation only: the caller owns the
   * rule and reports a missing value through `errors.countries`.
   */
  requireCountry?: boolean;
  /** Onboarding accepts a one-element array; other consumers keep multiple values. */
  singleCountry?: boolean;
  /** Editors that hydrate stored fields supply the same options they validate against. */
  fieldsOfScienceOptions?: FieldOfScienceCategory[];
  /** Edit mode preserves the stored license and offers vocabulary replacements. */
  existingLicense?: string;
}

// Mock collections data - fallback when API collections are not available
const mockCollections = [
  { value: "weather", label: "Weather Collection" },
  { value: "math", label: "Math Collection" },
  { value: "language", label: "Language Collection" },
  { value: "lifelong", label: "Lifelong Learning Collection" },
];

// Mock licenses with descriptions
const mockLicensesWithDescriptions = [
  {
    value: "cc-by-4.0",
    label: "CC BY 4.0",
    description:
      "This license allows reusers to distribute, remix, adapt, and build upon the material in any medium or format, so long as attribution is given to the creator.",
  },
  {
    value: "cc-by-sa-4.0",
    label: "CC BY-SA 4.0",
    description:
      "This license allows reusers to distribute, remix, adapt, and build upon the material in any medium or format, so long as attribution is given to the creator. The license allows for commercial use. If you remix, adapt, or build upon the material, you must license the modified material under identical terms.",
  },
  {
    value: "mit",
    label: "MIT License",
    description:
      "A short and simple permissive license with conditions only requiring preservation of copyright and license notices.",
  },
  {
    value: "apache-2.0",
    label: "Apache License 2.0",
    description:
      "A permissive license whose main conditions require preservation of copyright and license notices.",
  },
  {
    value: "custom",
    label: "Add Custom License",
    description: "Create a custom license for your dataset.",
  },
];

export function Classification({
  data,
  onChange,
  errors,
  showCollection = true,
  requireCountry = false,
  singleCountry = false,
  fieldsOfScienceOptions,
  existingLicense,
}: ClassificationProps) {
  const { hasToken, getFieldsOfScience, getLicenses } = useApi();
  const { apiCollections, isLoadingApiCollections } = useCollections();
  const [fieldsOfScienceCategories, setFieldsOfScienceCategories] = useState<
    FieldOfScienceCategory[]
  >([]);
  const [licenses, setLicenses] = useState<
    { value: string; label: string; description?: string; urls?: string[] }[]
  >([]);
  const [isLoadingFields, setIsLoadingFields] = useState(true);
  const [isLoadingLicenses, setIsLoadingLicenses] = useState(true);
  const [selectedLicense, setSelectedLicense] = useState<any>(null);
  const [customLicenseName, setCustomLicenseName] = useState<string>("");
  const loadOwnFields = fieldsOfScienceOptions === undefined;
  const canAddCustomLicense = existingLicense === undefined;

  useEffect(() => {
    if (!hasToken || !loadOwnFields) return;
    setIsLoadingFields(true);
    loadFieldsOfScience(getFieldsOfScience)
      .then(setFieldsOfScienceCategories)
      .catch((error) => {
        logError("Error fetching fields of science", error);
        setFieldsOfScienceCategories([]);
      })
      .finally(() => {
        setIsLoadingFields(false);
      });
  }, [getFieldsOfScience, hasToken, loadOwnFields]);

  useEffect(() => {
    if (!hasToken) return;
    const controller = new AbortController();
    const { signal } = controller;
    setIsLoadingLicenses(true);
    const request = canAddCustomLicense
      ? getLicenses()
      : getLicenses({ signal, retryOn401: false });
    request
      .then((data) => {
        if (signal.aborted) return;
        const licenseOptions = processLicenses(data);
        setLicenses([
          ...licenseOptions,
          { value: "custom", label: "Add Custom License" },
        ]);
      })
      .catch((error) => {
        if (signal.aborted) return;
        logError("Error fetching licenses", error);
        setLicenses(canAddCustomLicense ? mockLicensesWithDescriptions : []);
      })
      .finally(() => {
        if (!signal.aborted) setIsLoadingLicenses(false);
      });
    return () => controller.abort();
  }, [canAddCustomLicense, getLicenses, hasToken]);

  const handleFieldChange = (field: keyof ClassificationData, value: any) => {
    onChange({
      ...data,
      [field]: value,
    });
  };

  const handleLicenseChange = (licenseValue: string) => {
    handleFieldChange("license", licenseValue);
    if (canAddCustomLicense && licenseValue === "custom") {
      setSelectedLicense(null);
      // Keep previously typed custom name; do not clear automatically
    } else {
      const license = (
        licenses.length ? licenses : mockLicensesWithDescriptions
      ).find((l) => l.value === licenseValue);
      setSelectedLicense(
        license || { value: licenseValue, label: licenseValue },
      );
      // Clear custom name when switching away from custom
      setCustomLicenseName("");
    }
  };

  const getCollectionIcon = (code?: string) => {
    const commonProps = {
      strokeWidth: 1.25,
      className: "w-4 h-4 text-icon",
    } as const;
    if (!code) return <Star {...commonProps} />;
    switch (code.toLowerCase()) {
      case "weather":
      case "meteo":
        return <CloudSun {...commonProps} />;
      case "math":
      case "mathe":
        return <Calculator {...commonProps} />;
      case "lifelong":
      case "learning":
        return <GraduationCap {...commonProps} />;
      case "language":
      case "languages":
        return <Languages {...commonProps} />;
      default:
        return <Star {...commonProps} />;
    }
  };

  // Generate collection options from API collections only
  const generateCollectionOptions = () => {
    const baseOptions = [
      {
        value: "",
        label: "No collection",
        icon: <X strokeWidth={1.25} className="w-4 h-4 text-icon" />,
      },
    ];

    if (isLoadingApiCollections) {
      return baseOptions;
    }

    const collectionOptions = apiCollections.map((collection) => ({
      value: collection.id,
      label: collection.name,
      icon: getCollectionIcon(collection.code),
    }));

    // If no API collections are available, fall back to mock collections
    if (collectionOptions.length === 0) {
      return [
        ...baseOptions,
        ...mockCollections.map((c) => ({
          value: c.value,
          label: c.label.replace(/ Collection$/i, ""),
          icon: getCollectionIcon(c.value),
        })),
      ];
    }

    return [...baseOptions, ...collectionOptions];
  };

  const collectionOptions = generateCollectionOptions();

  const defaultLicenseOptions = licenses
    .filter((l) => l.value !== "custom")
    .map((license) => ({ value: license.value, label: license.label }));

  const groupedLicenseOptions = [];
  if (!isLoadingLicenses) {
    if (canAddCustomLicense) {
      groupedLicenseOptions.push({
        label: "Custom",
        options: [{ value: "custom", label: "Add Custom License" }],
      });
    } else if (
      existingLicense &&
      !defaultLicenseOptions.some(
        (license) => license.value === existingLicense,
      )
    ) {
      groupedLicenseOptions.push({
        label: "Current",
        options: [
          {
            value: existingLicense,
            label:
              mockLicensesWithDescriptions.find(
                (license) =>
                  license.value !== "custom" &&
                  license.value === existingLicense.toLowerCase(),
              )?.label ?? existingLicense,
          },
        ],
      });
    }
    groupedLicenseOptions.push({
      label: "Default",
      options: defaultLicenseOptions,
    });
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Field of Science */}
      <div>
        <h4 className="text-body-14-medium sm:text-sm font-medium text-gray-750 mb-1">
          Field of Science <span className="ml-0.5 text-red-550">*</span>
        </h4>
        {loadOwnFields && isLoadingFields ? (
          <div className="flex justify-center items-center h-16 sm:h-20">
            <div className="animate-spin rounded-full h-5 w-5 sm:h-6 sm:w-6 border-b-2 border-blue-600"></div>
          </div>
        ) : fieldsOfScienceOptions?.length === 0 ? (
          <InlineNotice
            tone="caution"
            title="Fields of science are unavailable."
            body="Any saved values are kept."
          />
        ) : (
          <HierarchicalDropdown
            selectedCodes={data.fieldsOfScience}
            onSelectedCodesChange={(codes) =>
              handleFieldChange("fieldsOfScience", codes)
            }
            categories={fieldsOfScienceOptions ?? fieldsOfScienceCategories}
            placeholder="Search..."
            searchPlaceholder="Search..."
            noOptionsText="No fields of science found"
          />
        )}
        {errors.fieldsOfScience && (
          <p className="mt-1 text-descriptions-12-regular text-red-500">
            {errors.fieldsOfScience}
          </p>
        )}
      </div>

      {/* Collection */}
      {showCollection ? (
        <div>
          <h4 className="text-body-14-medium sm:text-sm font-medium text-gray-750 mb-1">
            Collection
          </h4>
          {isLoadingApiCollections ? (
            <div className="flex justify-center items-center h-8 sm:h-10">
              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
            </div>
          ) : (
            <Select
              options={collectionOptions}
              value={data.collection}
              onChange={(value) => handleFieldChange("collection", value)}
              placeholder="Select a collection"
              error={errors.collection}
            />
          )}
          {errors.collection && (
            <p className="mt-1 text-descriptions-12-regular text-red-500">
              {errors.collection}
            </p>
          )}
        </div>
      ) : null}

      <div>
        <Select
          label="License"
          required
          groupedOptions={groupedLicenseOptions}
          value={data.license}
          onChange={handleLicenseChange}
          placeholder="Select a license"
          error={errors.license}
        />

        {canAddCustomLicense && data.license === "custom" ? (
          <div className="mt-3">
            <Input
              name="customLicenseName"
              label="Custom License Name"
              required
              placeholder="Enter custom license name"
              value={customLicenseName}
              onChange={(e) => setCustomLicenseName(e.target.value)}
              error={
                data.license === "custom" && customLicenseName.trim() === ""
                  ? "Custom license name is required"
                  : undefined
              }
            />
          </div>
        ) : (
          selectedLicense && (
            <LicenseCard
              license={selectedLicense}
              primaryUrl={selectedLicense.urls?.[0]}
            />
          )
        )}
      </div>

      <KeywordInput
        label="Languages"
        value={data.languages}
        onChange={(languages) => handleFieldChange("languages", languages)}
        placeholder="Enter language codes separate with commas e.g. en, de, fr"
        error={errors.languages}
        required={false}
      />

      <KeywordInput
        label="Country"
        value={data.countries}
        onChange={(countries) => handleFieldChange("countries", countries)}
        placeholder={
          singleCountry
            ? "Enter a country code, e.g. US"
            : "Enter country-code separate with commas e.g. US, DE, IT"
        }
        error={errors.countries}
        required={requireCountry}
        maxItems={singleCountry ? 1 : undefined}
      />
    </div>
  );
}
