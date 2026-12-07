import { describe, expect, it } from "vitest";
import { droppedDatasetsNotice, resolveHandover } from "./resolve";

const A = "3e0a9d64-2c51-4b8f-9a7d-6f1b0c2e4d75";
const B = "b7c1e4a2-9d38-4f60-8c25-1a7e3b9d05f4";
const C = "c1b9e4a7-5d23-4f80-8e6a-9f0d3b7c1e52";

describe("resolveHandover", () => {
  it("keeps the handed-over order, not the returned one, and names the kept datasets", () => {
    const resolved = resolveHandover(
      [A, B],
      [
        { id: B, name: "Rainfall", permissions: ["searchdataset"] },
        { id: A, name: "Air quality", permissions: ["searchdataset"] },
      ],
    );

    expect(resolved).toEqual({
      ids: [A, B],
      names: { [A]: "Air quality", [B]: "Rainfall" },
      dropped: 0,
    });
  });

  it.each([
    ["not returned", []],
    ["browse-only", [{ id: A, name: "x", permissions: ["browsedataset"] }]],
    ["returned without permissions", [{ id: A, name: "x" }]],
  ])("drops a dataset that is %s", (_label, returned) => {
    expect(resolveHandover([A], returned)).toEqual({
      ids: [],
      names: {},
      dropped: 1,
    });
  });

  it("keeps a returned dataset without own grant when the user may search globally, but not a missing one", () => {
    const resolved = resolveHandover(
      [A, B],
      [{ id: A, name: "Air quality" }],
      ["SearchDataset"],
    );

    expect(resolved).toEqual({
      ids: [A],
      names: { [A]: "Air quality" },
      dropped: 1,
    });
  });

  it("matches IDs whatever their letter case", () => {
    const resolved = resolveHandover(
      [A.toUpperCase()],
      [{ id: A, name: "Air quality", permissions: ["searchdataset"] }],
    );

    expect(resolved.ids).toEqual([A.toUpperCase()]);
  });

  it("counts every dataset it could not keep", () => {
    const resolved = resolveHandover(
      [A, B, C],
      [{ id: B, name: "Rainfall", permissions: ["searchdataset"] }],
    );

    expect(resolved).toMatchObject({ ids: [B], dropped: 2 });
  });
});

describe("droppedDatasetsNotice", () => {
  it("uses the singular for one dataset", () => {
    expect(droppedDatasetsNotice(1)).toBe(
      "1 dataset was removed because you cannot search it or it no longer exists.",
    );
  });

  it("uses the plural for more", () => {
    expect(droppedDatasetsNotice(3)).toBe(
      "3 datasets were removed because you cannot search them or they no longer exist.",
    );
  });
});
