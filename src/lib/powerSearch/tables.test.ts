import { describe, expect, it } from "vitest";
import { decodeQueryableTables } from "./tables";

const ERA5 = "da70868b-0000-4000-8000-000000000001";
const CONNECTION = "c0000000-0000-4000-8000-000000000001";

const era5Properties = {
  dataset: { id: ERA5, name: "Era5land" },
  distributions: [
    {
      id: CONNECTION,
      kind: 3,
      labels: ["RelationalDatabase", "Data", "dg:DatabaseConnection"],
      name: "ds_era5_land",
      encodingFormat: "text/sql",
    },
    {
      id: "f0000000-0000-4000-8000-000000000001",
      kind: 1,
      labels: ["Table", "Data", "cr:FileObject"],
      name: "meteo_tmin",
      encodingFormat: "text/sql",
      containedIn: [CONNECTION],
    },
    {
      id: "f0000000-0000-4000-8000-000000000002",
      kind: 1,
      labels: ["CSV", "Data", "cr:FileObject"],
      name: "stations.csv",
      encodingFormat: "text/csv",
    },
    {
      id: "f0000000-0000-4000-8000-000000000003",
      kind: 1,
      labels: ["Data", "cr:FileObject", "Sheet"],
      name: "Summary",
      encodingFormat:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
    { id: "f0000000-0000-4000-8000-000000000004", kind: 2, name: "raw" },
  ],
};

describe("decodeQueryableTables", () => {
  it("keeps database tables with their connection and CSV files, and nothing else", () => {
    const tables = decodeQueryableTables(ERA5, era5Properties);

    expect(tables).toEqual([
      {
        key: `${ERA5}/f0000000-0000-4000-8000-000000000001`,
        datasetId: ERA5,
        datasetName: "Era5land",
        fileObjectId: "f0000000-0000-4000-8000-000000000001",
        name: "meteo_tmin",
        kind: "database",
        sqlNames: ["meteo_tmin"],
        databaseConnectionId: CONNECTION,
      },
      {
        key: `${ERA5}/f0000000-0000-4000-8000-000000000002`,
        datasetId: ERA5,
        datasetName: "Era5land",
        fileObjectId: "f0000000-0000-4000-8000-000000000002",
        name: "stations.csv",
        kind: "csv",
        sqlNames: ["stations.csv", "stations"],
      },
    ]);
  });

  it("binds a database table by its name only, ignoring any contentUrl", () => {
    const table = era5Properties.distributions[1];
    const [decoded] = decodeQueryableTables(ERA5, {
      distributions: [
        era5Properties.distributions[0],
        { ...table, contentUrl: "ds_era5_land.public.meteo_tmin" },
      ],
    });
    expect(decoded.sqlNames).toEqual(["meteo_tmin"]);
  });

  it("leaves out a database table whose connection is missing or not unique", () => {
    const table = era5Properties.distributions[1];
    expect(
      decodeQueryableTables(ERA5, {
        distributions: [{ ...table, containedIn: [] }],
      }),
    ).toEqual([]);
    expect(
      decodeQueryableTables(ERA5, {
        distributions: [
          era5Properties.distributions[0],
          { ...era5Properties.distributions[0], id: "c2" },
          { ...table, containedIn: [CONNECTION, "c2"] },
        ],
      }),
    ).toEqual([]);
  });

  it("returns nothing for a body it cannot read", () => {
    expect(decodeQueryableTables(ERA5, null)).toEqual([]);
    expect(decodeQueryableTables(ERA5, { distributions: "x" })).toEqual([]);
  });
});
