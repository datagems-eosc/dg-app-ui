import assert from "node:assert/strict";
import test from "node:test";
import {
  toProposedDataset,
  toProposedDatasets,
} from "../src/lib/proposedDataset";

test("toProposedDataset - keeps id, name and a trimmed headline", () => {
  assert.deepEqual(
    toProposedDataset({
      id: "basel",
      name: "Basel weather",
      headline: "  Hourly observations since 1990  ",
    }),
    {
      id: "basel",
      title: "Basel weather",
      headline: "Hourly observations since 1990",
    },
  );
});

test("toProposedDataset - leaves out a missing, blank or non-text headline", () => {
  for (const headline of [undefined, "", "   ", 42, null]) {
    assert.deepEqual(
      toProposedDataset({ id: "basel", name: "Basel weather", headline }),
      { id: "basel", title: "Basel weather" },
    );
  }
});

test("toProposedDataset - drops a dataset without a text id or name", () => {
  for (const dataset of [
    undefined,
    { name: "Basel weather" },
    { id: "basel" },
    { id: 7, name: "Basel weather" },
    { id: "basel", name: 7 },
  ]) {
    assert.equal(toProposedDataset(dataset), null);
  }
});

test("toProposedDatasets - keeps the order and drops broken or missing datasets", () => {
  assert.deepEqual(
    toProposedDatasets([
      { id: "basel", name: "Basel weather" },
      undefined,
      { id: "rain" },
      { name: "Wind" },
      { id: "snow", name: "Snow depth", headline: "Daily depth" },
    ]),
    [
      { id: "basel", title: "Basel weather" },
      { id: "snow", title: "Snow depth", headline: "Daily depth" },
    ],
  );
});

test("toProposedDatasets - returns an empty list for no datasets", () => {
  assert.deepEqual(toProposedDatasets([]), []);
});
