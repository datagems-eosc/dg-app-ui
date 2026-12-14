import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { gatewayErrorFromResponse } from "@/lib/gatewayError";
import {
  CORRELATION_ID,
  commonErrorBody,
  upstreamErrorCause,
} from "@/lib/gatewayError.fixtures";
import { useFilePreviewContent } from "./useFilePreviewContent";

const entry = {
  id: "file",
  name: "file.json",
  data: {
    type: "json" as const,
    filename: "file.json",
    fileSize: "1 KB",
    description: "",
    keywords: [],
    content: "",
  },
};
it.each([
  [403, { text: "Previewing this file needs download access." }],
  [500, { text: "We couldn't load the preview." }],
])("shows an explicit byte-preview failure for %s", async (status, error) => {
  const download = vi
    .fn()
    .mockRejectedValue(
      gatewayErrorFromResponse(status, { message: "private" }),
    );
  const { result } = renderHook(() =>
    useFilePreviewContent("dataset", entry, download),
  );
  await waitFor(() => expect(result.current.status).toBe("error"));
  expect(result.current).toMatchObject({ error });
});
it("keeps the Gateway's reference of a failed byte preview", async () => {
  const download = vi
    .fn()
    .mockRejectedValue(
      gatewayErrorFromResponse(
        424,
        commonErrorBody({ causes: [upstreamErrorCause(500)] }),
      ),
    );
  const { result } = renderHook(() =>
    useFilePreviewContent("dataset", entry, download),
  );
  await waitFor(() => expect(result.current.status).toBe("error"));
  expect(result.current).toMatchObject({
    error: {
      text: "We couldn't load the preview.",
      reference: CORRELATION_ID,
    },
  });
});
it("ignores delayed content after dataset or file changes", async () => {
  let resolve!: (response: Response) => void;
  const pending = new Promise<Response>((done) => {
    resolve = done;
  });
  const download = vi
    .fn()
    .mockReturnValueOnce(pending)
    .mockResolvedValue(new Response("new content"));
  const { result, rerender } = renderHook(
    ({ id }) => useFilePreviewContent(id, entry, download),
    { initialProps: { id: "old" } },
  );
  rerender({ id: "new" });
  await waitFor(() =>
    expect(result.current).toMatchObject({
      status: "ready",
      data: { content: "new content" },
    }),
  );
  await act(async () => {
    resolve(new Response("old content"));
  });
  expect(result.current).toMatchObject({
    status: "ready",
    data: { content: "new content" },
  });
});
it("retries failed bytes and keeps JSON bounded", async () => {
  const download = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(
      new Response(Array.from({ length: 200 }, (_, i) => String(i)).join("\n")),
    );
  const { result } = renderHook(() =>
    useFilePreviewContent("dataset", entry, download),
  );
  await waitFor(() => expect(result.current.status).toBe("error"));
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.status).toBe("ready"));
  if (result.current.status === "ready" && result.current.data.type === "json")
    expect(result.current.data.content.split("\n")).toHaveLength(150);
});
it("releases PDF blob URLs when selection changes", async () => {
  const create = vi.fn(() => "blob:preview");
  const revoke = vi.fn();
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    },
  );
  try {
    const pdf = {
      id: "pdf",
      name: "file.pdf",
      data: {
        type: "pdf" as const,
        filename: "file.pdf",
        fileSize: "1 KB",
        description: "",
        keywords: [],
        fileUrl: "",
        totalPages: 0,
      },
    };
    const download = vi
      .fn()
      .mockImplementation(async () => new Response("content"));
    const { result, rerender } = renderHook(
      ({ showPdf }) =>
        useFilePreviewContent("dataset", showPdf ? pdf : entry, download),
      { initialProps: { showPdf: true } },
    );
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(create).toHaveBeenCalledTimes(1);
    rerender({ showPdf: false });
    expect(revoke).toHaveBeenCalledWith("blob:preview");
  } finally {
    vi.unstubAllGlobals();
  }
});
it("keeps the preview on transport refresh and uses the latest transport for retry", async () => {
  const initial = vi
    .fn()
    .mockImplementation(async () => new Response("original content"));
  const refreshed = vi
    .fn()
    .mockImplementation(async () => new Response("refreshed content"));
  const { result, rerender } = renderHook(
    ({ download }) => useFilePreviewContent("dataset", entry, download),
    { initialProps: { download: initial } },
  );
  await waitFor(() =>
    expect(result.current).toMatchObject({
      status: "ready",
      data: { content: "original content" },
    }),
  );
  rerender({ download: refreshed });
  expect(result.current).toMatchObject({
    status: "ready",
    data: { content: "original content" },
  });
  expect(refreshed).not.toHaveBeenCalled();
  act(() => result.current.retry());
  await waitFor(() =>
    expect(result.current).toMatchObject({
      status: "ready",
      data: { content: "refreshed content" },
    }),
  );
  expect(refreshed).toHaveBeenCalledTimes(1);
});
it("keeps an in-flight preview when the transport refreshes", async () => {
  let resolve!: (response: Response) => void;
  const initial = vi.fn().mockReturnValue(
    new Promise<Response>((done) => {
      resolve = done;
    }),
  );
  const refreshed = vi
    .fn()
    .mockImplementation(async () => new Response("replacement"));
  const { result, rerender } = renderHook(
    ({ download }) => useFilePreviewContent("dataset", entry, download),
    { initialProps: { download: initial } },
  );
  rerender({ download: refreshed });
  expect(refreshed).not.toHaveBeenCalled();
  await act(async () => resolve(new Response("pending content")));
  expect(result.current).toMatchObject({
    status: "ready",
    data: { content: "pending content" },
  });
  expect(initial).toHaveBeenCalledTimes(1);
});
it("does not create a PDF URL when unmounted while its blob is pending", async () => {
  const create = vi.fn((_blob: Blob) => "blob:late");
  const revoke = vi.fn();
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    },
  );
  try {
    let resolve!: (value: Blob) => void;
    const pending = new Promise<Blob>((done) => {
      resolve = done;
    });
    const response = new Response("PDF");
    const readBlob = vi.spyOn(response, "blob").mockReturnValue(pending);
    const pdf = {
      id: "pdf",
      name: "original.pdf",
      data: {
        type: "pdf" as const,
        filename: "original.pdf",
        fileSize: "1 KB",
        description: "",
        keywords: [],
        fileUrl: "",
        totalPages: 0,
      },
    };
    const download = vi.fn().mockResolvedValue(response);
    const { unmount } = renderHook(() =>
      useFilePreviewContent("dataset", pdf, download),
    );
    await waitFor(() => expect(readBlob).toHaveBeenCalledTimes(1));
    unmount();
    await act(async () => {
      resolve(await new Response("PDF").blob());
    });
    expect(create).not.toHaveBeenCalled();
    expect(revoke).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
