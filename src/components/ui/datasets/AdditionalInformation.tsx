"use client";

import { DATASET_TEXT_LIMITS } from "@/lib/datasetMetadata/limits";
import { Input } from "../Input";
import { Textarea } from "../Textarea";

interface AdditionalInformationData {
  referenceString: string;
  sourceLink: string;
}

interface AdditionalInformationProps {
  data: AdditionalInformationData;
  onChange: (data: AdditionalInformationData) => void;
  errors: {
    referenceString?: string;
    sourceLink?: string;
  };
}

export function AdditionalInformation({
  data,
  onChange,
  errors,
}: AdditionalInformationProps) {
  const handleFieldChange = (
    field: keyof AdditionalInformationData,
    value: string,
  ) => {
    onChange({
      ...data,
      [field]: value,
    });
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div>
        <Textarea
          name="citation"
          label="Reference String (Citation)"
          value={data.referenceString}
          onChange={(e) => handleFieldChange("referenceString", e.target.value)}
          placeholder="How should this dataset be cited?"
          rows={3}
          error={errors.referenceString}
          maxLength={DATASET_TEXT_LIMITS.citation}
        />
        <div className="mt-1 text-xs text-gray-650 text-right">
          {data.referenceString.length}/{DATASET_TEXT_LIMITS.citation}
        </div>
      </div>

      <Input
        label="Dataset Source Link"
        value={data.sourceLink}
        onChange={(e) => handleFieldChange("sourceLink", e.target.value)}
        placeholder="https://..."
        error={errors.sourceLink}
        type="url"
      />
    </div>
  );
}
