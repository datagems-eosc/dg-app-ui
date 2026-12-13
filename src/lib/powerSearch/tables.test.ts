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
        columns: null,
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
        columns: null,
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

  describe("columns", () => {
    // Trimmed from dev `GET /dataset/{id}/properties` (Era5land, 13 December).
    const TMIN_ID = "c7a2b9b7-8127-4ad9-8092-bd739e920a8d";
    const TMAX_ID = "68c6e50b-a882-4254-8ef3-ced6705266df";
    const connection = era5Properties.distributions[0];
    const databaseTable = (id: string, name: string) => ({
      ...era5Properties.distributions[1],
      id,
      name,
    });
    const field = (name: unknown, sources: unknown) => ({ name, sources });
    const withFields = (...fields: unknown[]) => ({
      distributions: [
        connection,
        databaseTable(TMIN_ID, "meteo_tmin"),
        databaseTable(TMAX_ID, "meteo_tmax"),
      ],
      recordSets: [{ fields: fields.slice(0, 3) }, { fields: fields.slice(3) }],
    });
    const columnsOf = (body: unknown) =>
      decodeQueryableTables(ERA5, body).map((table) => [
        table.name,
        table.columns,
      ]);

    it("names each table's columns from the fields sourced from it, in profile order", () => {
      expect(
        columnsOf(
          withFields(
            field("id", [TMIN_ID]),
            field("tmin", [TMIN_ID]),
            field("time", [TMIN_ID]),
            field("time", [TMAX_ID]),
            field("tmax", [TMAX_ID]),
          ),
        ),
      ).toEqual([
        ["meteo_tmin", ["id", "tmin", "time"]],
        ["meteo_tmax", ["time", "tmax"]],
      ]);
    });

    it("leaves columns unknown for a table no field points at, or a profile without record sets", () => {
      expect(columnsOf(withFields(field("tmin", [TMIN_ID])))).toEqual([
        ["meteo_tmin", ["tmin"]],
        ["meteo_tmax", null],
      ]);
      expect(columnsOf({ ...withFields(), recordSets: undefined })).toEqual([
        ["meteo_tmin", null],
        ["meteo_tmax", null],
      ]);
      expect(columnsOf({ ...withFields(), recordSets: "x" })).toEqual([
        ["meteo_tmin", null],
        ["meteo_tmax", null],
      ]);
    });

    it("lists a column once, and once per table for a field with several sources", () => {
      expect(
        columnsOf(
          withFields(
            field("id", [TMIN_ID, TMAX_ID]),
            field("tmin", [TMIN_ID]),
            field("id", [TMIN_ID]),
            field("tmax", [TMAX_ID]),
          ),
        ),
      ).toEqual([
        ["meteo_tmin", ["id", "tmin"]],
        ["meteo_tmax", ["id", "tmax"]],
      ]);
    });

    it("ignores malformed fields and record sets", () => {
      const body = withFields(
        field(undefined, [TMIN_ID]),
        field(7, [TMIN_ID]),
        field("", [TMIN_ID]),
        field("tmin", TMIN_ID),
        field("time", [7, TMIN_ID]),
        null,
      );
      body.recordSets.push({ fields: "x" as never }, null as never);
      expect(columnsOf(body)).toEqual([
        ["meteo_tmin", ["time"]],
        ["meteo_tmax", null],
      ]);
    });

    it("keeps a CSV file's column names as the profile writes them", () => {
      // Trimmed from dev (Climate related economic losses, 13 December).
      const CSV_ID = "d5046985-c9c1-4c67-949c-17a7b427c38e";
      const [csv] = decodeQueryableTables("d2", {
        distributions: [
          {
            id: CSV_ID,
            kind: 1,
            labels: ["CSV", "Data", "cr:FileObject"],
            name: "cli_iad_loss.csv",
            encodingFormat: "text/csv",
            containedIn: [],
          },
        ],
        recordSets: [
          {
            fields: [
              { name: "STRUCTURE", sources: [CSV_ID] },
              { name: "OBS_VALUE", sources: [CSV_ID] },
              { name: "geo", sources: [CSV_ID] },
            ],
          },
        ],
      });
      expect(csv.columns).toEqual(["STRUCTURE", "OBS_VALUE", "geo"]);
    });
  });

  it("returns nothing for a body it cannot read", () => {
    expect(decodeQueryableTables(ERA5, null)).toEqual([]);
    expect(decodeQueryableTables(ERA5, { distributions: "x" })).toEqual([]);
  });
});
