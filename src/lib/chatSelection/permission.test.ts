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
});
