import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sidebarProps = vi.fn();
const download = vi.hoisted(() => vi.fn());
const getSessionPrincipalId = vi.hoisted(() => vi.fn<() => string | null>());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  usePathname: () => "/datasets/test-id",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
    downloadDatasetFile: download,
    sessionPrincipalId: getSessionPrincipalId(),
    datasetPermissions: { scope: null },
  }),
}));

beforeEach(() => {
  getSessionPrincipalId.mockReturnValue("user");
});

vi.mock("./DatasetHeader/DatasetHeader", () => ({
  default: () => null,
}));
vi.mock(
  "./DatasetRecommendationsSection/DatasetRecommendationsSection",
  () => ({
    default: () => null,
    DatasetRecommendationsSection: () => null,
  }),
);
vi.mock("./DatasetSidebar/DatasetSidebar", () => ({
  default: (props: Record<string, unknown>) => {
    sidebarProps(props);
    return null;
  },
}));

vi.mock("@/lib/datasetProfileMetadata", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/datasetProfileMetadata")>();
  return {
    ...actual,
    deriveProfileMetadata: vi.fn(actual.deriveProfileMetadata),
  };
});

import type { DatasetPlus } from "@/data/dataset";
import { deriveProfileMetadata } from "@/lib/datasetProfileMetadata";
import DatasetDetailsPageContent from "./DatasetDetailsPageContent";

const mockDataset: DatasetPlus = {
  id: "ds-1",
  title: "Test Dataset",
  description: "Test",
  license: "MIT",
  size: "1 MB",
  datePublished: "2024-01-01",
  category: "Math",
  access: "Open Access",
  lastUpdated: "2024-01-01",
  tags: [],
  permissions: ["Browse"],
  profileRaw: null,
} as unknown as DatasetPlus;

describe("DatasetDetailsPageContent selection controls", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hides dead selection controls", () => {
    render(<DatasetDetailsPageContent dataset={mockDataset} />);
    expect(
      screen.queryByRole("button", { name: /^select$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /selected/i }),
    ).not.toBeInTheDocument();
  });

  it("hides the unwired Edit control", () => {
    render(<DatasetDetailsPageContent dataset={mockDataset} />);
    expect(
      screen.queryByRole("button", { name: /^edit$/i }),
    ).not.toBeInTheDocument();
  });
});

it("distinguishes an unreadable file profile from a dataset with no files", () => {
  const { rerender } = render(
    <DatasetDetailsPageContent dataset={mockDataset} />,
  );
  expect(screen.getByText("No files in this dataset")).toBeInTheDocument();
  rerender(
    <DatasetDetailsPageContent
      dataset={{ ...mockDataset, profileRaw: "invalid JSON" }}
    />,
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    "The file profile could not be loaded",
  );
});

describe("DatasetDetailsPageContent – publication and permission forwarding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const lastSidebarProps = () =>
    sidebarProps.mock.calls.at(-1)?.[0] as Record<string, unknown>;

  it("forwards an explicit unknown sharing state instead of coercing it", () => {
    render(
      <DatasetDetailsPageContent
        dataset={
          {
            ...mockDataset,
            access: undefined,
            sharing: "unknown",
          } as DatasetPlus
        }
      />,
    );

    expect(lastSidebarProps().sharing).toBe("unknown");
  });

  it("treats a dataset with no publication claim as unknown, not Restricted", () => {
    render(
      <DatasetDetailsPageContent
        dataset={{ ...mockDataset, access: undefined } as DatasetPlus}
      />,
    );

    expect(lastSidebarProps().sharing).toBe("unknown");
  });

  it("still honours the legacy binary access label", () => {
    render(<DatasetDetailsPageContent dataset={mockDataset} />);
    expect(lastSidebarProps().sharing).toBe("public");

    render(
      <DatasetDetailsPageContent
        dataset={{ ...mockDataset, access: "Restricted" } as DatasetPlus}
      />,
    );
    expect(lastSidebarProps().sharing).toBe("restricted");
  });

  it("keeps unreadable permission evidence distinct from an empty read", () => {
    render(
      <DatasetDetailsPageContent
        dataset={{ ...mockDataset, permissions: undefined } as DatasetPlus}
      />,
    );
    expect(lastSidebarProps().permissions).toBeUndefined();
    expect(lastSidebarProps().hasBrowsePermission).toBe(false);

    render(
      <DatasetDetailsPageContent
        dataset={{ ...mockDataset, permissions: [] } as DatasetPlus}
      />,
    );
    expect(lastSidebarProps().permissions).toEqual([]);
  });

  it("forwards the caller capabilities it was given", () => {
    render(
      <DatasetDetailsPageContent
        dataset={
          { ...mockDataset, permissions: ["Browse", "Download"] } as DatasetPlus
        }
      />,
    );

    const props = lastSidebarProps();
    expect(props.permissions).toEqual(["Browse", "Download"]);
    expect(props.hasDownloadPermission).toBe(true);
    expect(props.hasManagePermission).toBe(false);
  });
});
it.each([
  [null, "No files in this dataset"],
  [{ nodes: [], edges: [] }, "No files in this dataset"],
  ["not json", "The file profile could not be loaded"],
])(
  "omits the contents section and skip link when no contents are available (%j)",
  (profileRaw, message) => {
    render(
      <DatasetDetailsPageContent dataset={{ ...mockDataset, profileRaw }} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(message);
    expect(
      screen.queryByRole("heading", { name: "Inside this dataset" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Skip to dataset contents" }),
    ).not.toBeInTheDocument();
  },
);

const downloadableDataset = {
  ...mockDataset,
  permissions: ["Download"],
  profileRaw: {
    nodes: [
      {
        id: "original-file",
        labels: ["cr:FileObject"],
        properties: {
          name: "original.hash.bin",
          encodingFormat: "application/octet-stream",
        },
      },
    ],
    edges: [],
  },
} as DatasetPlus;

it("makes the contents skip link the first tab stop and focuses the section heading", async () => {
  const user = userEvent.setup();
  render(<DatasetDetailsPageContent dataset={downloadableDataset} />);

  await user.tab();
  expect(
    screen.getByRole("link", { name: "Skip to dataset contents" }),
  ).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(
    screen.getByRole("heading", { name: "Inside this dataset", level: 2 }),
  ).toHaveFocus();
  await user.tab();
  expect(screen.getByRole("button", { name: "Download file" })).toHaveFocus();
});

it("keeps the skip link when the contents section has only unlinked summaries", () => {
  render(
    <DatasetDetailsPageContent
      dataset={{
        ...mockDataset,
        profileRaw: {
          nodes: [
            {
              id: "summary",
              labels: ["cr:RecordSet"],
              properties: { summary: "Dataset summary" },
            },
          ],
          edges: [],
        },
      }}
    />,
  );

  expect(
    screen.getByRole("link", { name: "Skip to dataset contents" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("region", { name: "Inside this dataset" }),
  ).toHaveTextContent("Other summaries");
});

it("offers a real download even when the selected file has no preview", async () => {
  download.mockRejectedValueOnce(new Error("offline"));
  render(<DatasetDetailsPageContent dataset={downloadableDataset} />);
  fireEvent.click(screen.getByRole("button", { name: "Download file" }));
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Download failed. Try again.",
    ),
  );
  expect(download).toHaveBeenCalledWith(
    "ds-1",
    "original-file",
    expect.any(AbortSignal),
  );
  expect(screen.getByText("No preview for this file")).toBeInTheDocument();
});

const twoFiles = {
  ...downloadableDataset,
  profileRaw: {
    nodes: [
      ...(downloadableDataset.profileRaw as { nodes: object[] }).nodes,
      {
        id: "second-file",
        labels: ["cr:FileObject"],
        properties: { name: "second.bin" },
      },
    ],
    edges: [],
  },
} as DatasetPlus;

const pick = (name: RegExp) =>
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "Dataset files" })).getByRole(
      "button",
      { name },
    ),
  );

it("downloads the file selected in Inside this dataset", async () => {
  download.mockRejectedValueOnce(new Error("offline"));
  render(<DatasetDetailsPageContent dataset={twoFiles} />);
  pick(/second\.bin/);
  fireEvent.click(screen.getByRole("button", { name: "Download file" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Download failed. Try again.",
  );
  expect(download).toHaveBeenLastCalledWith(
    "ds-1",
    "second-file",
    expect.any(AbortSignal),
  );
});

it("shows and downloads the first remaining file when the selected one disappears", async () => {
  const remainingDataset = {
    ...downloadableDataset,
    profileRaw: {
      nodes: [
        {
          id: "remaining-file",
          labels: ["cr:FileObject"],
          properties: { name: "remaining.bin" },
        },
      ],
      edges: [],
    },
  } as DatasetPlus;
  const { rerender } = render(<DatasetDetailsPageContent dataset={twoFiles} />);
  pick(/second\.bin/);
  rerender(<DatasetDetailsPageContent dataset={remainingDataset} />);
  expect(
    within(screen.getByRole("article")).getByRole("heading"),
  ).toHaveTextContent("remaining.bin");
  download.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Download file" }));
  await screen.findByRole("alert");
  expect(download).toHaveBeenLastCalledWith(
    "ds-1",
    "remaining-file",
    expect.any(AbortSignal),
  );
});

it("counts each table once in the facts bar when a database is connected twice", () => {
  const connection = (id: string) => ({
    id,
    labels: ["dg:DatabaseConnection"],
    properties: { name: "ds_era5_land", encodingFormat: "text/sql" },
  });
  const table = (id: string) => ({
    id,
    labels: ["cr:FileObject", "Table"],
    properties: { name: "meteo_tp", encodingFormat: "text/sql" },
  });
  render(
    <DatasetDetailsPageContent
      dataset={
        {
          ...mockDataset,
          profileRaw: {
            nodes: [
              connection("c1"),
              connection("c2"),
              table("t1"),
              table("t2"),
            ],
            edges: [
              { from: "t1", to: "c1", labels: ["containedIn"] },
              { from: "t2", to: "c2", labels: ["containedIn"] },
            ],
          },
        } as DatasetPlus
      }
    />,
  );
  expect(screen.getByRole("button", { name: /^1 table,/ })).toHaveTextContent(
    "1",
  );
});

it("reads the profile metadata once for the facts bar and the contents", () => {
  vi.mocked(deriveProfileMetadata).mockClear();
  const profileRaw = {
    nodes: [
      {
        id: "csv",
        labels: ["cr:FileObject"],
        properties: { name: "a.csv", encodingFormat: "text/csv" },
      },
    ],
    edges: [],
  };
  render(
    <DatasetDetailsPageContent
      dataset={{ ...mockDataset, profileRaw } as DatasetPlus}
    />,
  );
  expect(deriveProfileMetadata).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: /^1 file,/ })).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /tables?, go to Inside/ }),
  ).not.toBeInTheDocument();
});

it("counts a workbook and its listed sheet as one file in the facts bar", () => {
  const excel =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  render(
    <DatasetDetailsPageContent
      dataset={
        {
          ...mockDataset,
          profileRaw: {
            nodes: [
              {
                id: "book",
                labels: ["cr:FileObject"],
                properties: { name: "a.xlsx", encodingFormat: excel },
              },
              {
                id: "s1",
                labels: ["cr:FileObject"],
                properties: { name: "Data" },
              },
            ],
            edges: [{ from: "s1", to: "book", labels: ["containedIn"] }],
          },
        } as DatasetPlus
      }
    />,
  );
  expect(screen.getByRole("button", { name: /^1 file,/ })).toBeInTheDocument();
});

it.each([[undefined], [[]], [["Browse"]], [["Manage"]]])(
  "hides Download without a positive dataset permission (%j)",
  (permissions) => {
    render(
      <DatasetDetailsPageContent
        dataset={{ ...downloadableDataset, permissions } as DatasetPlus}
      />,
    );
    expect(
      screen.queryByRole("button", { name: /download/i }),
    ).not.toBeInTheDocument();
  },
);

it("hides Download without a session principal even with dataset permission", () => {
  getSessionPrincipalId.mockReturnValue(null);
  render(<DatasetDetailsPageContent dataset={downloadableDataset} />);
  expect(
    screen.queryByRole("button", { name: "Download file" }),
  ).not.toBeInTheDocument();
});

it("does not use a RecordSet as a downloadable FileObject", () => {
  render(
    <DatasetDetailsPageContent
      dataset={
        {
          ...downloadableDataset,
          profileRaw: {
            nodes: [
              {
                id: "table",
                labels: ["cr:RecordSet"],
                properties: { name: "table" },
              },
            ],
            edges: [],
          },
        } as DatasetPlus
      }
    />,
  );
  expect(
    screen.queryByRole("button", { name: /download/i }),
  ).not.toBeInTheDocument();
});

it("disables Download and announces its pending state", async () => {
  download.mockReturnValue(new Promise(() => {}));
  render(<DatasetDetailsPageContent dataset={downloadableDataset} />);
  fireEvent.click(screen.getByRole("button", { name: "Download file" }));
  expect(
    screen.getByRole("button", { name: "Downloading file" }),
  ).toBeDisabled();
  expect(screen.getByText("Downloading...")).toBeInTheDocument();
});

it("shows the Overview card with the permissions column, and a target for the file count", () => {
  render(<DatasetDetailsPageContent dataset={downloadableDataset} />);
  const overview = screen.getByRole("region", { name: "Overview" });
  expect(overview).toHaveTextContent("Test");
  expect(sidebarProps).toHaveBeenCalled();
  expect(
    screen.queryByRole("heading", { name: "Dataset Details" }),
  ).not.toBeInTheDocument();
  const contents = document.getElementById("dataset-contents");
  expect(contents).not.toBeNull();
  expect(contents).toHaveAttribute("tabindex", "-1");
});
