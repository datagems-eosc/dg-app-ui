import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  gatewayErrorFromNetworkFailure,
  gatewayErrorFromResponse,
} from "@/lib/gatewayError";
import { upstreamFailureBody } from "@/lib/gatewayError.fixtures";
import { DatasetUpload, type UploadedFile } from "./DatasetUpload";

type Upload = (
  files: File[],
  onProgress?: (loaded: number, total: number) => void,
) => Promise<string[]>;

/** The uploader is controlled; this holds its file list like the form does. */
const Harness = ({
  onUpload,
  onChange,
}: {
  onUpload: Upload;
  onChange?: (files: UploadedFile[]) => void;
}) => {
  const [files, setFiles] = useState<UploadedFile[]>([]);
  return (
    <DatasetUpload
      files={files}
      onFilesChange={(next) => {
        setFiles(next);
        onChange?.(next);
      }}
      onUpload={onUpload}
    />
  );
};

const selectFile = async (container: HTMLElement, file: File) => {
  const input = container.querySelector(
    'input[type="file"]',
  ) as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
  });
};

const csv = () => new File(["a,b\n1,2"], "readings.csv", { type: "text/csv" });

describe("DatasetUpload file-transfer feedback", () => {
  it("does not show a thrown transfer error, and retries the same file", async () => {
    const user = userEvent.setup();
    const file = csv();
    const onUpload = vi
      .fn<Upload>()
      .mockRejectedValueOnce(
        new Error('Server error (500): {"trace":"S3 bucket dg-staging"}'),
      )
      .mockResolvedValueOnce(["staging/readings.csv"]);
    const changes: UploadedFile[][] = [];
    const { container } = render(
      <Harness onUpload={onUpload} onChange={(next) => changes.push(next)} />,
    );

    await selectFile(container, file);

    expect(await screen.findByText("Upload failed")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Retry the upload, or remove this file if you don't need it.",
      ),
    ).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/Server error|S3 bucket|trace/);

    const failedId = changes.at(-1)?.[0]?.id;
    await user.click(screen.getByRole("button", { name: "Retry upload" }));

    expect(await screen.findByText("File uploaded")).toBeInTheDocument();
    // The existing retry: the same File object, one more transfer, same card.
    expect(onUpload).toHaveBeenCalledTimes(2);
    expect(onUpload.mock.calls[1]?.[0]).toEqual([file]);
    const last = changes.at(-1)?.[0];
    expect(last?.id).toBe(failedId);
    expect(last?.stagedPath).toBe("staging/readings.csv");
  });

  it("does not show the internal missing-location text", async () => {
    const onUpload = vi.fn<Upload>().mockResolvedValue([""]);
    const { container } = render(<Harness onUpload={onUpload} />);

    await selectFile(container, csv());

    expect(await screen.findByText("Upload failed")).toBeInTheDocument();
    expect(container.textContent).not.toContain("No path returned");
    expect(
      screen.getByRole("button", { name: "Retry upload" }),
    ).toBeInTheDocument();
  });

  it("removes a failed file with the existing control", async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn<Upload>().mockRejectedValue(new Error("boom"));
    const { container } = render(<Harness onUpload={onUpload} />);

    await selectFile(container, csv());
    await screen.findByText("Upload failed");

    await user.click(screen.getByRole("button", { name: "Remove file" }));
    expect(screen.queryByText("readings.csv")).toBeNull();
    expect(onUpload).toHaveBeenCalledTimes(1);
  });
});

describe("DatasetUpload controls inside a form", () => {
  /** AddDatasetForm wraps the uploader; its controls must not submit it. */
  const renderInForm = (onRemoteUploadNotSupported?: (m: string) => void) => {
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    const utils = render(
      <form onSubmit={onSubmit}>
        <DatasetUpload
          files={[]}
          onFilesChange={vi.fn()}
          onUpload={vi.fn<Upload>()}
          onRemoteUploadNotSupported={onRemoteUploadNotSupported}
        />
      </form>,
    );
    return { ...utils, onSubmit };
  };

  it("opens the file picker from Browse local files without submitting", async () => {
    const user = userEvent.setup();
    const { container, onSubmit } = renderInForm();
    const input = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    const pick = vi.spyOn(input, "click");

    await user.click(
      screen.getByRole("button", { name: "Browse local files" }),
    );

    expect(pick).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows remote locations from Add remote location without submitting", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderInForm();

    await user.click(
      screen.getByRole("button", { name: "Add remote location" }),
    );

    expect(screen.getByText("Choose remote location")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("reports the remote upload refusal from Upload dataset without submitting", async () => {
    const user = userEvent.setup();
    const onRemoteUploadNotSupported = vi.fn();
    const { onSubmit } = renderInForm(onRemoteUploadNotSupported);

    await user.click(
      screen.getByRole("button", { name: "Add remote location" }),
    );
    await user.click(screen.getByRole("button", { name: /Direct url/ }));
    await user.type(
      screen.getByPlaceholderText("https://server.com/file.csv..."),
      "https://server.com/readings.csv",
    );
    await user.click(screen.getByRole("button", { name: "Upload dataset" }));

    expect(onRemoteUploadNotSupported).toHaveBeenCalledWith(
      "Remote URL upload requires administrator privileges.",
    );
    expect(screen.queryByText("Choose remote location")).toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("DatasetUpload Gateway failure message", () => {
  it("shows the classified message and reference instead of the retry hint", async () => {
    const onUpload = vi
      .fn<Upload>()
      .mockRejectedValue(
        gatewayErrorFromResponse(
          424,
          upstreamFailureBody(503, "DataManagement"),
        ),
      );
    const { container } = render(<Harness onUpload={onUpload} />);

    await selectFile(container, csv());

    expect(await screen.findByText("Upload failed")).toBeInTheDocument();
    expect(
      screen.getByText("The service is temporarily unavailable."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show error details" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Retry the upload/)).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/underpinning/);
  });

  it("shows the unavailable message without a reference when no response came back", async () => {
    const onUpload = vi
      .fn<Upload>()
      .mockRejectedValue(gatewayErrorFromNetworkFailure(new Event("error")));
    const { container } = render(<Harness onUpload={onUpload} />);

    await selectFile(container, csv());

    expect(await screen.findByText("Upload failed")).toBeInTheDocument();
    expect(
      screen.getByText("The service is temporarily unavailable."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Show error details" }),
    ).not.toBeInTheDocument();
  });

  it("drops the Gateway message when a retry fails for another reason", async () => {
    const user = userEvent.setup();
    const onUpload = vi
      .fn<Upload>()
      .mockRejectedValueOnce(
        gatewayErrorFromResponse(
          424,
          upstreamFailureBody(503, "DataManagement"),
        ),
      )
      .mockRejectedValueOnce(new Error("Upload cancelled"));
    const { container } = render(<Harness onUpload={onUpload} />);

    await selectFile(container, csv());
    await screen.findByText("The service is temporarily unavailable.");

    await user.click(screen.getByRole("button", { name: "Retry upload" }));

    expect(
      await screen.findByText(
        "Retry the upload, or remove this file if you don't need it.",
      ),
    ).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/temporarily unavailable/);
    expect(container.textContent).not.toMatch(/Upload cancelled/);
  });

  it("drops the Gateway message when a retry returns no stored path", async () => {
    const user = userEvent.setup();
    const onUpload = vi
      .fn<Upload>()
      .mockRejectedValueOnce(
        gatewayErrorFromResponse(
          424,
          upstreamFailureBody(503, "DataManagement"),
        ),
      )
      .mockResolvedValueOnce([""]);
    const { container } = render(<Harness onUpload={onUpload} />);

    await selectFile(container, csv());
    await screen.findByText("The service is temporarily unavailable.");

    await user.click(screen.getByRole("button", { name: "Retry upload" }));

    expect(
      await screen.findByText(
        "Retry the upload, or remove this file if you don't need it.",
      ),
    ).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/temporarily unavailable/);
    expect(container.textContent).not.toMatch(/Reference:/);
  });

  it("clears the Gateway message as soon as a retry starts", async () => {
    const user = userEvent.setup();
    const onUpload = vi
      .fn<Upload>()
      .mockRejectedValueOnce(
        gatewayErrorFromResponse(
          424,
          upstreamFailureBody(503, "DataManagement"),
        ),
      )
      .mockReturnValueOnce(new Promise<string[]>(() => {}));
    const changes: UploadedFile[][] = [];
    const { container } = render(
      <Harness onUpload={onUpload} onChange={(next) => changes.push(next)} />,
    );

    await selectFile(container, csv());
    await screen.findByText("The service is temporarily unavailable.");

    await user.click(screen.getByRole("button", { name: "Retry upload" }));

    const retrying = changes.at(-1)?.[0];
    expect(retrying?.status).toBe("uploading");
    expect(retrying?.failure).toBeUndefined();
  });

  it("does not retry a failed file while another file is uploading", async () => {
    const user = userEvent.setup();
    const onUpload = vi
      .fn<Upload>()
      .mockRejectedValueOnce(
        gatewayErrorFromResponse(
          424,
          upstreamFailureBody(503, "DataManagement"),
        ),
      )
      .mockReturnValueOnce(new Promise<string[]>(() => {}));
    const { container } = render(<Harness onUpload={onUpload} />);

    await selectFile(container, csv());
    await screen.findByText("The service is temporarily unavailable.");
    await selectFile(
      container,
      new File(["x"], "notes.txt", { type: "text/plain" }),
    );

    const retry = screen.getByRole("button", { name: "Retry upload" });
    expect(retry).toBeDisabled();
    await user.click(retry);
    expect(onUpload).toHaveBeenCalledTimes(2);
  });
});
