"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { downloadFilename, saveOriginalFile } from "@/lib/fileDownload";
import { ownCopy, type ShownError } from "@/lib/gatewayError";

const DOWNLOAD_FAILED = "Download failed. Try again.";

interface DownloadTarget {
  datasetId: string;
  fileId: string | undefined;
  filename: string;
  principalId: string | null;
  allowed: boolean;
}

type Download = (
  datasetId: string,
  fileId: string,
  signal?: AbortSignal,
) => Promise<Response>;
export type OriginalDownloadStatus = "idle" | "pending" | "error";
type Status = OriginalDownloadStatus;

export function useOriginalFileDownload(
  { datasetId, fileId, filename, principalId, allowed }: DownloadTarget,
  download: Download,
) {
  const operation = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<ShownError | null>(null);

  useLayoutEffect(() => {
    setStatus("idle");
    setError(null);
    return () => {
      operation.current?.abort();
      operation.current = null;
    };
  }, [datasetId, fileId, principalId, allowed]);

  const start = async () => {
    if (operation.current || !allowed || !fileId || !datasetId || !principalId)
      return;
    const controller = new AbortController();
    operation.current = controller;
    setStatus("pending");
    setError(null);
    // Transport can finish after an abort, including while reading the body.
    const isCurrent = () =>
      !controller.signal.aborted && operation.current === controller;
    try {
      const response = await download(datasetId, fileId, controller.signal);
      if (!isCurrent()) return;
      if (!response.ok) throw new Error("Download failed");
      const blob = await response.blob();
      if (!isCurrent()) return;
      saveOriginalFile(blob, downloadFilename(response, filename));
      setStatus("idle");
    } catch (failure) {
      if (!isCurrent()) return;
      setStatus("error");
      setError(ownCopy(failure, DOWNLOAD_FAILED));
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  };
  return { status, error, start };
}
