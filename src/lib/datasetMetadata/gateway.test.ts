import { expect, it, vi } from "vitest";
import { createDatasetMetadataGateway, type DatasetMetadata } from "./gateway";

it("starts the workflow with the full top-level metadata and returns the run ID", async () => {
  const dataset: DatasetMetadata & { doi: string } = {
    id: "0d6f2a3c-1b44-4e9a-8f07-52c1a7d9e380",
    name: "Coastal readings",
    headline: "Daily readings",
    description: "Current description",
    keywords: ["water"],
    fieldOfScience: ["EARTH AND RELATED ENVIRONMENTAL SCIENCES"],
    license: "cc-by-4.0",
    datePublished: "2024-06-18",
    language: ["en"],
    country: ["PL"],
    url: "https://example.test/dataset",
    citeAs: "Coastal readings, 2024",
    doi: "10.0000/example",
    permissions: ["EditDataset"],
  };
  const update = {
    id: dataset.id,
    name: dataset.name,
    headline: dataset.headline,
    description: "New description",
    keywords: dataset.keywords,
    fieldOfScience: dataset.fieldOfScience,
    license: dataset.license,
    datePublished: dataset.datePublished,
  };
  const request = vi.fn(async (_path: string, _init: RequestInit) =>
    Response.json({ id: "metadata-run", processId: "metadata-definition" }),
  );
  const gateway = createDatasetMetadataGateway(request, "editor");
  const { signal } = new AbortController();

  await expect(gateway.startUpdate(update, dataset, signal)).resolves.toBe(
    "metadata-run",
  );
  expect(request).toHaveBeenCalledTimes(1);
  const [path, init] = request.mock.calls[0];
  expect(path).toBe("/workflow-process/update-metadata");
  expect(init.method).toBe("POST");
  expect(JSON.parse(String(init.body))).toEqual({
    ...update,
    language: ["en"],
    country: ["PL"],
    url: "https://example.test/dataset",
    citeAs: "Coastal readings, 2024",
    doi: "10.0000/example",
  });
});
