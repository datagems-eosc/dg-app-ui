import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import EditDatasetForm from "@/components/AddDatasetForm/EditDatasetForm";
import { createDatasetMetadataGateway } from "@/lib/datasetMetadata/gateway";
import { decodeProcessSnapshot } from "@/lib/datasetOnboarding/decode";
import { readGatewayError } from "@/lib/gatewayError";
import { clearVocabularyCache } from "@/lib/vocabularyService";
import DatasetMetadataSection from "./DatasetMetadataSection";

const scope = {
  principalId: "account-a",
  gatewayOrigin: "https://gateway.example",
};
const datasetId = "0d6f2a3c-1b44-4e9a-8f07-52c1a7d9e380";
const storageKey = `metadata-update:${JSON.stringify([scope.gatewayOrigin, scope.principalId, datasetId])}`;
const dataset = {
  id: datasetId,
  name: "Coastal readings",
  headline: "Daily readings",
  description: "Temperatures from coastal stations.",
  fieldOfScience: ["Earth sciences"],
  keywords: ["ocean"],
  license: "cc-by-4.0",
  language: ["en"],
  country: ["PL"],
  url: "",
  citeAs: "",
  permissions: ["editdataset"],
};
const metadata = {
  findActiveUpdate: vi.fn().mockResolvedValue(null),
  read: vi.fn(),
  startUpdate: vi.fn(),
};
const getProcess = vi.fn();
const onRefresh = vi.fn();
let principalId = scope.principalId;
let credentialVersion = 0;
let workflowStatus = 0;

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => ({
    collections: [],
    isLoadingApiCollections: false,
  }),
}));
const permissionsGateway = {
  readGlobalPermissions: async () => ({
    evidence: { kind: "read", names: [], coverage: { kind: "exhaustive" } },
  }),
};
const workflowGateway = {
  getProcess,
  getConfig: async () => ({ ok: true, value: { items: [] } }),
};
const getFieldsOfScience = vi.fn(async () => ({
  hierarchy: [
    {
      code: "1",
      name: "Science",
      children: [
        { code: "1.1", name: "Earth sciences" },
        { code: "1.2", name: "Astronomy" },
      ],
    },
  ],
}));
const getLicenses = async () => [{ code: "cc-by-4.0", name: "CC BY 4.0" }];

vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
    hasToken: true,
    datasetPermissions: {
      auth: "available",
      scope: { ...scope, principalId },
      credentialVersion,
      gateway: permissionsGateway,
    },
    datasetMetadata: metadata,
    datasetOnboarding: {
      auth: "available",
      scope: { ...scope, principalId },
      gateway: workflowGateway,
    },
    getFieldsOfScience,
    getLicenses,
  }),
}));

beforeEach(() => {
  window.localStorage.clear();
  clearVocabularyCache();
  principalId = scope.principalId;
  credentialVersion = 0;
  workflowStatus = 0;
  metadata.findActiveUpdate.mockReset().mockResolvedValue(null);
  metadata.read.mockReset().mockResolvedValue(dataset);
  metadata.startUpdate.mockReset().mockResolvedValue("metadata-run");
  getProcess.mockReset().mockImplementation(async (id) =>
    decodeProcessSnapshot({
      id,
      status: workflowStatus,
      processId: "40bafc09-ffdd-4b21-a11d-adc2f886fcf7",
      dataset: { id: datasetId },
    }),
  );
  onRefresh.mockClear();
});

const section = () => (
  <DatasetMetadataSection datasetId={datasetId} onRefresh={onRefresh} />
);
const button = (name: string) => screen.getByRole("button", { name });
const open = async (name = "Edit metadata") =>
  fireEvent.click(await screen.findByRole("button", { name }));
const progress = () =>
  screen.findByRole("dialog", { name: "Metadata update progress" });
const titleInput = () => screen.findByRole("textbox", { name: /Title/ });
async function changeTitle(name = "Edited readings") {
  const title = await titleInput();
  fireEvent.change(title, { target: { value: name } });
  return title;
}

it.each([null, "old-run"])(
  "opens the active update with cached reference %s",
  async (cached) => {
    if (cached) window.localStorage.setItem(storageKey, cached);
    metadata.findActiveUpdate.mockResolvedValueOnce("remote-run");
    render(section());
    await open("View progress");
    expect(await progress()).toBeVisible();
    expect(screen.queryByRole("button", { name: "Edit metadata" })).toBeNull();
    expect(getProcess.mock.calls[0][0]).toBe("remote-run");
  },
);

it.each([
  {
    status: 403,
    notice: "You can't save changes to this dataset",
    refresh: true,
  },
  {
    status: 400,
    notice: "Check the dataset description.",
    refresh: false,
  },
  {
    status: 409,
    notice: "This dataset can't be updated right now",
    refresh: true,
  },
  {
    status: 503,
    notice: "We couldn't confirm that the update started",
    refresh: true,
  },
])(
  "keeps the draft after HTTP $status and refreshes on close only when needed",
  async ({ status, notice, refresh }) => {
    if (status === 400) {
      const gateway = createDatasetMetadataGateway(
        async () =>
          Response.json(
            {
              code: 102,
              visibility: "user",
              message: "Validation failed",
              context: {
                errors: [
                  {
                    field: "Description",
                    message: "Internal validation detail",
                  },
                ],
              },
            },
            { status },
          ),
        principalId,
      );
      metadata.startUpdate.mockImplementation(gateway.startUpdate);
    } else {
      metadata.startUpdate.mockImplementation(async () => {
        throw await readGatewayError(new Response("{}", { status }));
      });
    }
    render(section());
    await open();
    const title = await changeTitle();
    fireEvent.click(button("Save changes"));
    expect(await screen.findByText(notice)).toBeVisible();
    expect(screen.queryByText("Internal validation detail")).toBeNull();
    expect(title).toHaveValue("Edited readings");
    if (refresh) expect(button("Save changes")).toBeDisabled();
    if (status === 409)
      metadata.findActiveUpdate.mockResolvedValueOnce("remote-run");

    fireEvent.click(button("Cancel"));
    fireEvent.click(button("Discard changes"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onRefresh).toHaveBeenCalledTimes(refresh ? 1 : 0);
    if (status === 409)
      expect(
        await screen.findByRole("button", { name: "View progress" }),
      ).toBeVisible();
    expect(metadata.startUpdate).toHaveBeenCalledOnce();
  },
);

it("blocks closing during Save and restores progress in a fresh tab for the same account", async () => {
  let complete!: (id: string) => void;
  metadata.startUpdate.mockReturnValue(
    new Promise<string>((resolve) => {
      complete = resolve;
    }),
  );
  const user = userEvent.setup();
  const first = render(section());
  await open();
  await changeTitle();
  fireEvent.click(button("Save changes"));
  expect(await screen.findByText("Saving dataset metadata")).toBeVisible();
  await user.keyboard("{Escape}");
  expect(button("Cancel")).toBeDisabled();

  await act(async () => complete("metadata-run"));
  expect(await progress()).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "Edit metadata" })).toBeNull();
  first.unmount();

  const second = render(section());
  await open("View progress");
  expect(await progress()).toBeVisible();
  expect(metadata.startUpdate).toHaveBeenCalledOnce();
  second.unmount();

  principalId = "account-b";
  await act(async () => {
    render(section());
  });
  expect(button("Edit metadata")).toBeVisible();
  expect(screen.queryByRole("button", { name: "View progress" })).toBeNull();
  expect(getProcess).toHaveBeenCalledTimes(2);
});

it.each(["missing", "failed", "forbidden"])(
  "dismisses a %s workflow reference",
  async (state) => {
    window.localStorage.setItem(storageKey, "metadata-run");
    workflowStatus = 1;
    if (state !== "failed") {
      getProcess.mockResolvedValue({
        ok: false,
        failure: {
          kind: state === "missing" ? "unavailable-reference" : "forbidden",
        },
      });
    }
    render(section());
    await open("View progress");
    fireEvent.click(
      await screen.findByRole("button", { name: "Dismiss progress" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      await screen.findByRole("button", { name: "Edit metadata" }),
    ).toBeVisible();
    expect(window.localStorage.getItem(storageKey)).toBeNull();
  },
);

it.each([false, true])(
  "observes another tab's update without polling or replacing an idle draft (editor open: %s)",
  async (editing) => {
    render(section());
    if (editing) await open();
    const title = editing ? await changeTitle() : null;
    expect(getProcess).not.toHaveBeenCalled();

    window.localStorage.setItem(storageKey, "other-tab-workflow");
    fireEvent(
      window,
      new StorageEvent("storage", {
        key: storageKey,
        newValue: "other-tab-workflow",
        storageArea: window.localStorage,
      }),
    );

    if (title) {
      await act(async () => {});
      expect(getProcess).not.toHaveBeenCalled();
      metadata.startUpdate.mockImplementationOnce(async () => {
        throw await readGatewayError(new Response("{}", { status: 409 }));
      });
      fireEvent.click(button("Save changes"));
      expect(
        await screen.findByText("This dataset can't be updated right now"),
      ).toBeVisible();
      expect(button("Save changes")).toBeDisabled();
      expect(title).toHaveValue("Edited readings");
      expect(metadata.startUpdate).toHaveBeenCalledOnce();
      fireEvent.click(button("Cancel"));
      fireEvent.click(button("Discard changes"));
    }
    await waitFor(() =>
      expect(
        screen.getByRole("status", { name: "Metadata update" }),
      ).toHaveTextContent("Update in progress"),
    );
    expect(screen.queryByRole("button", { name: "Edit metadata" })).toBeNull();
    expect(getProcess).toHaveBeenCalledOnce();
  },
);

it("keeps failed progress on Cancel and lets the user submit a correction", async () => {
  window.localStorage.setItem(storageKey, "failed-metadata-run");
  workflowStatus = 1;
  render(section());
  await open("View progress");
  await open();
  expect(await titleInput()).toHaveValue(dataset.name);
  fireEvent.click(button("Cancel"));
  expect(
    screen.getByRole("status", { name: "Metadata update" }),
  ).toHaveTextContent("Update failed");
  expect(screen.queryByRole("button", { name: "Edit metadata" })).toBeNull();

  await open("View progress");
  await open();
  await changeTitle("Corrected title");
  workflowStatus = 0;
  fireEvent.click(button("Save changes"));
  expect(await progress()).toBeVisible();
  expect(metadata.startUpdate).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: "Corrected title" }),
    expect.any(AbortSignal),
  );
});

it("preserves the draft on a same-account session refresh until discard is confirmed", async () => {
  const user = userEvent.setup();
  const { rerender } = render(section());
  await open();
  const title = await changeTitle();
  const reads = metadata.read.mock.calls.length;

  credentialVersion += 1;
  rerender(section());
  expect(title).toHaveValue("Edited readings");
  expect(metadata.read).toHaveBeenCalledTimes(reads);

  const cancel = button("Cancel");
  await user.click(cancel);
  const confirmation = screen.getByRole("dialog", {
    name: "Discard unsaved changes?",
  });
  const keepEditing = within(confirmation).getByRole("button", {
    name: "Keep editing",
  });
  expect(keepEditing).toHaveFocus();
  await user.click(keepEditing);
  expect(cancel).toHaveFocus();
  expect(title).toHaveValue("Edited readings");

  await user.click(cancel);
  await user.click(button("Discard changes"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(metadata.startUpdate).not.toHaveBeenCalled();
  await open();
  expect(await titleInput()).toHaveValue(dataset.name);
});

it("keeps successful progress open while verifying the submitted values", async () => {
  workflowStatus = 2;
  render(section());
  await open();
  await changeTitle();
  metadata.read
    .mockResolvedValueOnce(dataset)
    .mockResolvedValue({ ...dataset, name: "Edited readings" });
  fireEvent.click(button("Save changes"));
  expect(await screen.findByText("Dataset metadata verified")).toBeVisible();
  expect(onRefresh).toHaveBeenCalledTimes(2);
});
it("clears a successful update while the dialog is closed", async () => {
  workflowStatus = 2;
  window.localStorage.setItem(storageKey, datasetId);
  render(section());
  await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
  expect(button("Edit metadata")).toBeEnabled();
  expect(window.localStorage.getItem(storageKey)).toBeNull();
});
it.each([/Keywords/, /Languages/])(
  "confirms discard for pending text in %s",
  async (placeholder) => {
    const user = userEvent.setup();
    render(section());
    await open();
    const input = await screen.findByRole("textbox", { name: placeholder });
    await user.type(input, "fr{Escape}");
    expect(
      screen.getByRole("dialog", { name: "Discard unsaved changes?" }),
    ).toBeVisible();
  },
);
it("does not submit a changed title when pressing Enter in science search", async () => {
  const user = userEvent.setup();
  render(section());
  await open();
  await changeTitle();
  await user.type(
    await screen.findByPlaceholderText("Search..."),
    "earth{Enter}",
  );
  expect(metadata.startUpdate).not.toHaveBeenCalled();
});
it("recovers a failed science edit after the vocabulary becomes available without a reload", async () => {
  getFieldsOfScience
    .mockRejectedValueOnce(new Error("offline"))
    .mockRejectedValueOnce(new Error("offline"));
  render(
    <EditDatasetForm
      datasetId={datasetId}
      failedSubmission={{
        baseline: dataset,
        update: { ...dataset, name: "My draft", fieldOfScience: ["Astronomy"] },
      }}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Retry loading fields of science",
    }),
  );
  expect(await screen.findByDisplayValue("My draft")).toBeVisible();
  fireEvent.click(button("Save changes"));
  await waitFor(() =>
    expect(metadata.startUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "My draft",
        fieldOfScience: ["Astronomy"],
      }),
      expect.any(AbortSignal),
    ),
  );
});
