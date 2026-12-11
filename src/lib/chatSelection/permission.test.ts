import { describe, expect, it } from "vitest";
import { DATASET_ID } from "@/lib/datasetPermissions/fixtures";
import { canChatWithDataset } from "./permission";

const dataset = (permissions?: unknown) => ({ id: DATASET_ID, permissions });

describe("canChatWithDataset", () => {
  it.each([
    ["Gateway array, lower case", ["searchdataset"]],
    ["Gateway array with other grants", ["browsedataset", "searchdataset"]],
    ["array in Pascal case", ["SearchDataset"]],
    ["legacy object", { searchDataset: true }],
  ])("allows a dataset the user may search (%s)", (_label, permissions) => {
    expect(canChatWithDataset(dataset(permissions))).toBe(true);
  });

  it.each([
    ["browse-only array", ["browsedataset"]],
    ["empty array", []],
    ["legacy object with search false", { searchDataset: false }],
    ["browse-only legacy object", { browseDataset: true }],
    ["missing permissions", undefined],
    ["null permissions", null],
    ["unreadable array", [1, 2]],
    ["unreadable object", { somethingElse: true }],
    ["unknown name only", ["searchdatasets"]],
  ])("refuses %s (fail closed)", (_label, permissions) => {
    expect(canChatWithDataset(dataset(permissions))).toBe(false);
  });

  describe("with the user's global permissions", () => {
    it.each([
      ["Pascal case", ["CreateCollection", "SearchDataset"]],
      ["lower case", ["searchdataset"]],
      ["upper case", ["SEARCHDATASET"]],
    ])("allows a dataset without own grant (%s)", (_label, global) => {
      expect(canChatWithDataset(dataset(undefined), global)).toBe(true);
      expect(canChatWithDataset(dataset(["browsedataset"]), global)).toBe(true);
    });

    it.each([
      ["unavailable", null],
      ["not loaded", undefined],
      ["empty", []],
      ["without SearchDataset", ["BrowseDataset", "PowerSearchDataset"]],
    ])("falls back to the dataset's own grant when %s", (_label, global) => {
      expect(canChatWithDataset(dataset(undefined), global)).toBe(false);
      expect(canChatWithDataset(dataset(["searchdataset"]), global)).toBe(true);
    });
  });
});
