import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DatasetContentItem } from "@/lib/datasetContents";
import { gatewayErrorFromResponse } from "@/lib/gatewayError";
import {
  CORRELATION_ID,
  commonErrorBody,
  upstreamErrorCause,
} from "@/lib/gatewayError.fixtures";
import type { FilePreviewData } from "@/types/filePreview";
import type { ContentTab } from "../FilePreview/FilePreviewTabs";
import ContentCard from "./ContentCard";

const gatewayFailure = () =>
  gatewayErrorFromResponse(
    424,
    commonErrorBody({ causes: [upstreamErrorCause(500)] }),
  );

vi.mock("../FilePreview/PdfFilePreview", () => ({
  default: ({ data }: { data: { fileUrl: string } }) => (
    <p>PDF pages from {data.fileUrl}</p>
  ),
}));

afterEach(() => vi.restoreAllMocks());

const tabular: FilePreviewData = {
  type: "tabular",
  filename: "assessment.csv",
  fileSize: "1057461 B",
  description: "",
  columns: [{ id: "c1", name: "score", type: "number", visible: true }],
  rows: [{ id: "r1", cells: [{ columnId: "c1", value: 7 }] }],
  totalRows: 9546,
  statistics: [{ columnId: "c1" }],
  dataQuality: { status: "unavailable" },
} as unknown as FilePreviewData;

const csv: DatasetContentItem = {
  id: "csv",
  sourceId: "csv",
  name: "assessment.c130d67a.csv",
  kind: "file",
  format: "CSV",
  size: "1.0 MB",
  rows: 9546,
  columns: 1,
  entry: { id: "csv", name: "assessment.c130d67a.csv", data: tabular },
  ambiguous: false,
  summaries: [],
  downloadId: "csv",
  downloadName: "assessment.c130d67a.csv",
};

const summary = {
  id: "rs",
  name: "rs",
  summary: "Answers to algebra questions.",
  keywords: ["algebra", "geometry"],
};

const pdf = (
  bytes: string,
  previewLimit?: DatasetContentItem["previewLimit"],
): DatasetContentItem => ({
  id: "pdf",
  sourceId: "pdf",
  name: "Adult Nursing Practice.pdf",
  kind: "file",
  format: "PDF",
  size: bytes,
  entry: {
    id: "pdf",
    name: "Adult Nursing Practice.pdf",
    mimeType: "application/pdf",
    data: {
      type: "pdf",
      filename: "Adult Nursing Practice.pdf",
      fileSize: "",
      description: "",
      fileUrl: "",
      totalPages: 0,
    },
  },
  previewLimit,
  ambiguous: false,
  summaries: [summary],
  downloadId: "pdf",
  downloadName: "Adult Nursing Practice.pdf",
});

function Card({
  item,
  initialTab = "preview",
  download = vi.fn(),
  permissions = true,
  principalId = "user",
  showFormat = false,
}: {
  item: DatasetContentItem;
  initialTab?: ContentTab;
  download?: ReturnType<
    typeof vi.fn<(...args: unknown[]) => Promise<Response>>
  >;
  permissions?: boolean;
  /** "unknown" stands for a session whose principal is not resolved yet. */
  principalId?: string | null;
  showFormat?: boolean;
}) {
  const [tab, setTab] = useState<ContentTab>(initialTab);
  return (
    <ContentCard
      datasetId="ds"
      item={item}
      showFormat={showFormat}
      tab={tab}
      onTabChange={setTab}
      download={download}
      principalId={principalId === "unknown" ? undefined : principalId}
      canDownload={permissions}
    />
  );
}

const tabNames = () =>
  screen.queryAllByRole("tab").map((tab) => tab.textContent);

describe("ContentCard", () => {
  it("names the selection as the profile gives it, with its facts", () => {
    render(<Card item={csv} />);
    expect(
      screen.getByRole("heading", { name: "assessment.c130d67a.csv" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1.0 MB · 9,546 rows · 1 column")).toBeVisible();
    expect(screen.queryByText(/CSV/)).not.toBeInTheDocument();
  });

  it("states the format when the dataset mixes formats", () => {
    render(<Card item={csv} showFormat />);
    expect(
      screen.getByText("CSV · 1.0 MB · 9,546 rows · 1 column"),
    ).toBeVisible();
  });

  it("gives a table without a summary its data tabs only", () => {
    render(<Card item={csv} />);
    expect(tabNames()).toEqual(["Preview", "Statistics", "Data quality"]);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("score");
  });

  it("puts Summary first, with the text and then the Keywords", () => {
    render(
      <Card item={{ ...csv, summaries: [summary] }} initialTab="summary" />,
    );
    expect(tabNames()).toEqual([
      "Summary",
      "Preview",
      "Statistics",
      "Data quality",
    ]);
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveTextContent("Answers to algebra questions.");
    expect(panel).toHaveTextContent(/Keywords\s*algebra\s*geometry/);
  });

  it("renders the profiler summary as a Markdown list with emphasis", () => {
    const markdownSummary = {
      ...summary,
      summary: "- **Algebra** questions\n- Geometry questions",
    };
    render(
      <Card
        item={{ ...csv, summaries: [markdownSummary] }}
        initialTab="summary"
      />,
    );

    const panel = within(screen.getByRole("tabpanel"));
    const list = within(panel.getByRole("list", { name: "" }));
    expect(list.getAllByRole("listitem")).toHaveLength(2);
    expect(list.getByText("Algebra", { selector: "strong" })).toBeVisible();
    expect(list.getByText("Geometry questions")).toBeVisible();
  });

  it("shows Summary for keywords alone, without an empty text", () => {
    render(
      <Card
        item={{ ...csv, summaries: [{ ...summary, summary: undefined }] }}
        initialTab="summary"
      />,
    );
    expect(screen.getByRole("tabpanel").textContent).toMatch(/^Keywords/);
  });

  it("gives a PDF with a summary Summary and Preview, and falls back from a tab it lacks", () => {
    render(<Card item={pdf("136.8 KB")} initialTab="statistics" />);
    expect(tabNames()).toEqual(["Summary", "Preview"]);
    expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("does not request a PDF over 10 MB for preview and still offers Download", async () => {
    const download = vi.fn().mockReturnValue(new Promise(() => {}));
    render(
      <Card
        item={pdf("10.0 MB", "tooLarge")}
        initialTab="preview"
        download={download}
      />,
    );
    expect(screen.getByRole("tabpanel")).toHaveTextContent(
      "File too large to preview",
    );
    expect(download).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("tabpanel")).getByRole("button", {
        name: "Download",
      }),
    );
    expect(download).toHaveBeenCalledWith("ds", "pdf", expect.any(AbortSignal));
  });

  it("shows the too-large state without Download for users without the right", () => {
    render(
      <Card
        item={pdf("10.0 MB", "tooLarge")}
        initialTab="preview"
        permissions={false}
      />,
    );
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveTextContent("File too large to preview");
    expect(screen.queryByRole("button", { name: /download/i })).toBeNull();
  });

  it("previews a PDF within the cap from the original file", async () => {
    const createObjectURL = vi.fn(() => "blob:pdf");
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }),
    );
    const download = vi
      .fn()
      .mockResolvedValue(new Response(new Blob(["%PDF"]), { status: 200 }));
    render(
      <Card item={pdf("136.8 KB")} initialTab="preview" download={download} />,
    );
    expect(download).toHaveBeenCalledWith("ds", "pdf");
    expect(
      await screen.findByText("PDF pages from blob:pdf"),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it.each([
    ["file", "No preview for this file"],
    ["sheet", "No preview for this sheet"],
    ["table", "No preview for this table"],
  ] as const)("says when a %s has no preview", (kind, text) => {
    render(
      <Card
        item={{
          ...csv,
          kind,
          entry: undefined,
          rows: undefined,
          columns: undefined,
        }}
      />,
    );
    expect(screen.queryAllByRole("tab")).toEqual([]);
    expect(screen.getByRole("status")).toHaveTextContent(text);
  });

  it("downloads the original file, and the workbook for a sheet", async () => {
    const download = vi.fn().mockRejectedValue(new Error("offline"));
    render(
      <Card
        item={{
          ...csv,
          id: "s1",
          name: "Sheet1",
          kind: "sheet",
          parentName: "Structure.xlsx",
          downloadId: "book",
          downloadName: "Structure.xlsx",
        }}
        download={download}
      />,
    );
    expect(screen.getByText("Structure.xlsx")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Download failed. Try again.",
    );
    expect(download).toHaveBeenCalledWith(
      "ds",
      "book",
      expect.any(AbortSignal),
    );
  });

  it("keeps the Gateway's reference of a failed download", async () => {
    const download = vi.fn().mockRejectedValue(gatewayFailure());
    render(<Card item={csv} download={download} />);
    fireEvent.click(screen.getByRole("button", { name: "Download file" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Download failed. Try again.");
    fireEvent.click(
      within(alert).getByRole("button", { name: "Show error details" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Error details" }),
    ).toHaveTextContent(`Reference: ${CORRELATION_ID}`);
  });

  it("keeps the Gateway's reference of a failed preview", async () => {
    const download = vi.fn().mockRejectedValue(gatewayFailure());
    render(<Card item={json} initialTab="preview" download={download} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Show error details" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Error details" }),
    ).toHaveTextContent(`Reference: ${CORRELATION_ID}`);
  });

  it("offers no Download for a database table, which has no original file", () => {
    render(<Card item={{ ...csv, kind: "table", downloadId: undefined }} />);
    expect(screen.queryByRole("button", { name: /download/i })).toBeNull();
  });

  it("disables Download and announces it while it runs", () => {
    render(
      <Card
        item={csv}
        download={vi.fn().mockReturnValue(new Promise(() => {}))}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Download file" }));
    expect(
      screen.getByRole("button", { name: "Downloading file" }),
    ).toBeDisabled();
  });

  it("binds Statistics to the selection", () => {
    render(<Card item={csv} initialTab="statistics" />);
    expect(screen.getByRole("tab", { name: "Statistics" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Total rows9,546");
  });

  const json: DatasetContentItem = {
    ...pdf("2.0 KB"),
    id: "json",
    name: "model.json",
    format: "JSON",
    summaries: [],
    entry: {
      id: "json",
      name: "model.json",
      mimeType: "application/json",
      data: {
        type: "json",
        filename: "model.json",
        fileSize: "",
        description: "",
        keywords: [],
        content: "",
      },
    },
    downloadId: "json",
  };

  it("shows JSON bytes in the file card without a second header or Download control", async () => {
    const download = vi.fn().mockResolvedValue(new Response('{"score": 7}'));
    render(<Card item={json} download={download} />);

    expect(await screen.findByTestId("json-preview")).toHaveTextContent(
      '"score": 7',
    );
    expect(screen.getAllByRole("heading", { name: "model.json" })).toHaveLength(
      1,
    );
    expect(screen.getAllByRole("button", { name: /download/i })).toHaveLength(
      1,
    );
  });

  it.each([
    ["a PDF, browse only", pdf("136.8 KB"), false, "user"],
    ["a JSON, browse only", json, false, "user"],
    ["a PDF, no signed-in principal", pdf("136.8 KB"), true, null],
    ["a JSON, principal still unknown", json, true, "unknown"],
  ] as const)(
    "does not fetch the original of %s for preview",
    (_, item, permissions, principalId) => {
      const download = vi.fn();
      render(
        <Card
          item={item}
          initialTab="preview"
          download={download}
          permissions={permissions}
          principalId={principalId}
        />,
      );
      expect(download).not.toHaveBeenCalled();
      expect(screen.getByRole("status")).toHaveTextContent(
        "Previewing this file needs download access.",
      );
    },
  );

  it("shows the profile's sample of a table without download access", () => {
    const download = vi.fn();
    render(<Card item={csv} permissions={false} download={download} />);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("score");
    expect(download).not.toHaveBeenCalled();
  });

  it("does not fetch a PDF of unknown size for preview and offers Download", () => {
    const download = vi.fn().mockReturnValue(new Promise(() => {}));
    render(
      <Card
        item={{ ...pdf(""), size: undefined, previewLimit: "sizeUnknown" }}
        initialTab="preview"
        download={download}
      />,
    );
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveTextContent(
      "File size unknown, so it is not previewed",
    );
    expect(download).not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: "Download" }));
    expect(download).toHaveBeenCalledWith("ds", "pdf", expect.any(AbortSignal));
  });

  it("offers neither preview nor download for a file whose id the profile repeats", () => {
    const download = vi.fn();
    render(
      <Card
        item={{
          ...pdf("136.8 KB"),
          id: "dup#1",
          ambiguous: true,
          entry: undefined,
          summaries: [],
          downloadId: undefined,
        }}
        download={download}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "The profile gives this file's ID to more than one file, so it can't be previewed or downloaded",
    );
    expect(screen.queryByRole("button", { name: /download/i })).toBeNull();
    expect(download).not.toHaveBeenCalled();
  });

  it("shows the download's progress and failure in the extended view too", async () => {
    let fail: (error: Error) => void = () => {};
    const download = vi.fn().mockReturnValue(
      new Promise<Response>((_, reject) => {
        fail = reject;
      }),
    );
    render(<Card item={csv} download={download} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand preview" }));
    const dialog = screen.getByRole("dialog", { name: "Extended view" });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Download file" }),
    );
    expect(
      within(dialog).getByRole("button", { name: "Downloading file" }),
    ).toBeDisabled();
    fail(new Error("offline"));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Download failed. Try again.",
    );
  });

  it("keeps the Gateway's reference of a failed download in the extended view", async () => {
    const download = vi.fn().mockRejectedValue(gatewayFailure());
    render(<Card item={csv} download={download} />);
    fireEvent.click(screen.getByRole("button", { name: "Expand preview" }));
    const dialog = screen.getByRole("dialog", { name: "Extended view" });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Download file" }),
    );
    const alert = await within(dialog).findByRole("alert");
    fireEvent.click(
      within(alert).getByRole("button", { name: "Show error details" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Error details" }),
    ).toHaveTextContent(`Reference: ${CORRELATION_ID}`);
  });

  it("shows only the current selection's columns and report after the selection changes", () => {
    const first = {
      ...csv,
      entry: {
        ...csv.entry!,
        data: {
          ...tabular,
          columns: [
            {
              id: "c1",
              name: "price",
              type: "numeric",
              visible: true,
              inferredSemanticType: "rental price",
            },
          ],
          statistics: [{ columnId: "c1", mean: 91 }],
          dataQuality: {
            status: "available",
            summary: "First file report",
            findings: [],
          },
        } as unknown as FilePreviewData,
      },
    };
    const second = {
      ...csv,
      id: "second",
      name: "second.csv",
      entry: {
        ...csv.entry!,
        id: "second",
        data: {
          ...tabular,
          columns: [
            { id: "c1", name: "price", type: "numeric", visible: true },
          ],
          statistics: [{ columnId: "c1", mean: 52 }],
          dataQuality: { status: "unavailable" },
        } as unknown as FilePreviewData,
      },
    };
    const props = {
      datasetId: "ds",
      showFormat: false,
      tab: "statistics" as ContentTab,
      onTabChange: vi.fn(),
      download: vi.fn(),
      principalId: "user",
      canDownload: true,
    };
    const { rerender } = render(<ContentCard {...props} item={first} />);
    expect(screen.getByText("91")).toBeInTheDocument();
    expect(
      screen.getByText("Inferred semantic type: rental price"),
    ).toBeInTheDocument();
    rerender(<ContentCard {...props} item={second} />);
    expect(screen.getByText("52")).toBeInTheDocument();
    expect(screen.queryByText("91")).not.toBeInTheDocument();
    expect(
      screen.queryByText(/inferred semantic type/i),
    ).not.toBeInTheDocument();
    rerender(<ContentCard {...props} item={second} tab="dataQuality" />);
    expect(
      screen.getByText("No data quality report available."),
    ).toBeInTheDocument();
    expect(screen.queryByText("First file report")).not.toBeInTheDocument();
  });
});
