"use client";

import { useId } from "react";
import { DATASET_TEXT_LIMITS } from "@/lib/datasetMetadata/limits";
import { Input } from "../Input";
import { MarkdownEditor } from "../MarkdownEditor";
import { KeywordInput } from "./KeywordInput";

interface BasicInformationData {
  title: string;
  headline: string;
  description: string;
  keywords: string[];
}

interface BasicInformationProps {
  data: BasicInformationData;
  onPendingKeywordChange?: (pending: boolean) => void;
  onChange: (data: BasicInformationData) => void;
  errors: {
    title?: string;
    headline?: string;
    description?: string;
    keywords?: string;
  };
}

export function BasicInformation({
  data,
  onPendingKeywordChange,
  onChange,
  errors,
}: BasicInformationProps) {
  const id = useId();
  const handleFieldChange = (field: keyof BasicInformationData, value: any) => {
    onChange({
      ...data,
      [field]: value,
    });
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <Input
        label="Title"
        name={`${id}-title`}
        required
        value={data.title}
        onChange={(e) => handleFieldChange("title", e.target.value)}
        placeholder="Enter dataset title"
        error={errors.title}
      />

      <div>
        <Input
          label="Headline"
          name={`${id}-headline`}
          required
          value={data.headline}
          onChange={(e) => handleFieldChange("headline", e.target.value)}
          placeholder="Enter short headline"
          error={errors.headline}
          maxLength={DATASET_TEXT_LIMITS.headline}
        />
        <div className="mt-1 text-xs text-gray-650 text-right">
          {data.headline.length}/{DATASET_TEXT_LIMITS.headline}
        </div>
      </div>

      <MarkdownEditor
        label="Description"
        required
        value={data.description}
        onChange={(value) => handleFieldChange("description", value)}
        placeholder="Provide a detailed description of the dataset contents"
        error={errors.description}
        maxLength={DATASET_TEXT_LIMITS.description}
      />

      <KeywordInput
        label="Keywords"
        onPendingChange={onPendingKeywordChange}
        value={data.keywords}
        onChange={(keywords) => handleFieldChange("keywords", keywords)}
        placeholder="Separate with commas e.g. encyclopedia, historical texts, knowledge graph"
        error={errors.keywords}
        required={true}
        maxLength={DATASET_TEXT_LIMITS.keywords}
      />
    </div>
  );
}
