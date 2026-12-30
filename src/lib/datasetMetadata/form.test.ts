import { expect, it } from "vitest";
import {
  canRecoverFields,
  editDraft,
  matchesMetadataUpdate,
  prepareMetadataUpdate,
} from "./form";
import type { DatasetMetadata } from "./gateway";

const stored: DatasetMetadata = {
  id: "dataset-1",
  name: "Coastal readings",
  headline: "Daily readings",
  description: "Temperatures from coastal stations.",
  keywords: ["ocean"],
  fieldOfScience: ["Earth sciences"],
  license: "cc-by-4.0",
  language: ["en"],
  country: ["Poland"],
  url: "https://example.test/data",
  citeAs: "Coastal readings",
  permissions: ["editdataset"],
};

type Draft = ReturnType<typeof editDraft>;

it.each<{
  scenario: string;
  source?: Partial<DatasetMetadata>;
  current?: Partial<DatasetMetadata>;
  edit: (draft: Draft) => void;
  expected: Partial<ReturnType<typeof prepareMetadataUpdate>>;
  alreadySaved?: boolean;
}>([
  {
    scenario:
      "reuses fresh required and optional fields when editing a different field",
    current: {
      description: "A colleague's description",
      country: ["Germany"],
      language: ["de"],
      url: "https://new.example/",
    },
    edit: (draft) => {
      draft.additionalInfo.referenceString = "New citation";
    },
    expected: {
      update: expect.objectContaining({
        description: "A colleague's description",
        country: ["Germany"],
        citeAs: "New citation",
        language: ["de"],
        url: "https://new.example/",
      }),
    },
  },
  {
    scenario: "detects a conflicting change to the same field",
    current: { name: "A colleague's title" },
    edit: (draft) => {
      draft.basicInfo.title = "Edited title";
    },
    expected: { conflict: true, update: undefined },
  },
  {
    scenario: "recognizes an edit another editor has already applied",
    current: { name: "Edited title" },
    edit: (draft) => {
      draft.basicInfo.title = "Edited title";
    },
    expected: { update: expect.objectContaining({ name: "Edited title" }) },
    alreadySaved: true,
  },
  {
    scenario: "requires exactly one country",
    source: { country: [] },
    edit: (draft) => {
      draft.basicInfo.title = "Edited title";
    },
    expected: {
      errors: expect.objectContaining({
        classification: { countries: "Enter one country" },
      }),
      update: undefined,
    },
  },
  {
    scenario: "sends explicit empty values for cleared optional fields",
    edit: (draft) => {
      draft.classification.languages = [];
      draft.additionalInfo = { sourceLink: "", referenceString: "" };
    },
    expected: {
      update: expect.objectContaining({ language: [], url: "", citeAs: "" }),
    },
  },
  {
    scenario: "clears a whitespace-only citation",
    edit: (draft) => {
      draft.additionalInfo.referenceString = "  ";
    },
    expected: { update: expect.objectContaining({ citeAs: "" }) },
  },
  {
    scenario: "keeps an unchanged long citation when editing the title",
    source: { citeAs: "X".repeat(3001) },
    edit: (draft) => {
      draft.basicInfo.title = "Edited";
    },
    expected: { update: expect.objectContaining({ citeAs: "X".repeat(3001) }) },
  },
  {
    scenario: "preserves an unchanged legacy headline",
    source: { headline: "H".repeat(151) },
    edit: (draft) => {
      draft.basicInfo.title = "Edited title";
    },
    expected: {
      update: expect.objectContaining({
        headline: "H".repeat(151),
        name: "Edited title",
      }),
    },
  },
])(
  "$scenario",
  ({
    source: sourceChanges,
    current: changes,
    edit,
    expected,
    alreadySaved,
  }) => {
    const source = { ...stored, ...sourceChanges };
    const draft = editDraft(source, []);
    edit(draft);
    const current = { ...source, ...changes };
    const result = prepareMetadataUpdate(source, draft, [], current);
    expect({ ...result, update: result.update }).toMatchObject(expected);
    if (result.update) {
      expect(matchesMetadataUpdate(current, result.update)).toBe(
        alreadySaved ?? false,
      );
    }
  },
);

it("blocks recovery only when an unsaved science field change cannot be restored", () => {
  const update = { ...stored, fieldOfScience: ["Astronomy"] };
  expect(canRecoverFields(stored, update, stored, [])).toBe(false);
  expect(canRecoverFields(stored, update, update, [])).toBe(true);
  expect(canRecoverFields(stored, stored, stored, [])).toBe(true);
});
