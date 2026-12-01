import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { Page } from "react-pdf";
import { afterEach, expect, it, vi } from "vitest";
import type { PdfFilePreviewData } from "@/types/filePreview";
import PdfFilePreview from "./PdfFilePreview";

vi.mock("react-pdf", () => ({
  pdfjs: { GlobalWorkerOptions: {}, version: "test" },
  Page: vi.fn(
    ({ pageNumber, width }: { pageNumber: number; width: number }) => (
      <div data-testid={`pdf-page-${pageNumber}`} data-width={width} />
    ),
  ),
  Document: ({
    children,
    onLoadSuccess,
  }: {
    children: React.ReactNode;
    onLoadSuccess: (value: { numPages: number }) => void;
  }) => {
    useEffect(() => onLoadSuccess({ numPages: 5 }), [onLoadSuccess]);
    return <>{children}</>;
  },
}));

const pdf: PdfFilePreviewData = {
  type: "pdf",
  filename: "five.pdf",
  fileSize: "",
  description: "",
  keywords: [],
  fileUrl: "blob:test",
  totalPages: 0,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubResizeObserver() {
  const observe = vi.fn();
  const disconnect = vi.fn();
  let notify: (() => void) | undefined;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = observe;
      disconnect = disconnect;

      constructor(callback: () => void) {
        notify = callback;
      }
    },
  );
  return { observe, disconnect, resize: () => act(() => notify?.()) };
}

it("renders PDF pages at the frame's initial content width excluding its padding", () => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(432);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 432, 400),
  );
  render(
    <>
      <style>
        {
          '[data-testid="pdf-preview-pages"] { padding-left: 12px; padding-right: 20px; }'
        }
      </style>
      <PdfFilePreview data={pdf} />
    </>,
  );

  expect(screen.getByTestId("pdf-page-1")).toHaveAttribute("data-width", "400");
});

it("resizes pages while mounted and disconnects the observer on unmount", () => {
  const observer = stubResizeObserver();
  const clientWidth = vi
    .spyOn(HTMLElement.prototype, "clientWidth", "get")
    .mockReturnValue(400);
  const { unmount } = render(<PdfFilePreview data={pdf} />);
  expect(screen.getByTestId("pdf-page-1")).toHaveAttribute("data-width", "400");

  clientWidth.mockReturnValue(280);
  observer.resize();

  expect(screen.getByTestId("pdf-page-1")).toHaveAttribute("data-width", "280");
  expect(observer.observe).toHaveBeenCalledWith(
    screen.getByTestId("pdf-preview-pages"),
  );

  unmount();
  expect(observer.disconnect).toHaveBeenCalledTimes(1);
});

it("keeps the fallback while hidden and skips page renders for zero or repeated widths", () => {
  const observer = stubResizeObserver();
  const clientWidth = vi
    .spyOn(HTMLElement.prototype, "clientWidth", "get")
    .mockReturnValue(0);
  render(<PdfFilePreview data={pdf} />);
  expect(screen.getByTestId("pdf-page-1")).toHaveAttribute("data-width", "600");

  clientWidth.mockReturnValue(360);
  observer.resize();
  expect(screen.getByTestId("pdf-page-1")).toHaveAttribute("data-width", "360");

  vi.mocked(Page).mockClear();
  observer.resize();
  clientWidth.mockReturnValue(0);
  observer.resize();
  expect(Page).not.toHaveBeenCalled();
  expect(screen.getByTestId("pdf-page-1")).toHaveAttribute("data-width", "360");
});

it("shows remaining pages without repeating the file header or offering an unavailable download", () => {
  render(<PdfFilePreview data={pdf} />);
  expect(screen.getByText("+ 2 more pages")).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "five.pdf" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /download/i }),
  ).not.toBeInTheDocument();
});
