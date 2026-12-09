import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLayoutEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MONITORING_TIMING } from "@/hooks/useDatasetOnboardingProcess";
import { createDatasetMetadataGateway } from "@/lib/datasetMetadata/gateway";
import { decodeProcessSnapshot } from "@/lib/datasetOnboarding/decode";
import { readGatewayError } from "@/lib/gatewayError";
import {
  clearVocabularyCache,
  loadFieldsOfScience,
} from "@/lib/vocabularyService";

/**
 * Composition proof for the dataset details route.
 *
 * The permission decoder has its own focused tests; this file exists because
 * the original defect survived every one of those layers. The mapper, the page
 * content and the sidebar sections each looked reasonable in isolation while
 * the composed page showed permissions the caller did not have and a public
 * badge nobody had established. So the page, `DatasetDetailsPageContent`,
 * `DatasetSidebar` and its permission/visibility sections are all real here.
 * Only the surrounding shell and the unrelated heavy children are replaced.
 *
 * Payload provenance: dg-app-api `8988a7e879a2239b85dcb4a7f4ce932e368674fd`
 * `Model/Builder/DatasetBuilder.cs` with
 * `Common/Extensions.ReduceToAssignedPermissions`, which returns the requested
 * assigned permission names in lower case. Synthetic, not a live capture.
 */

const mockGetDatasetById = vi.fn();
const mockGetFieldsOfScience = vi.fn();
const mockGetCurrentUserContextGrants = vi.fn();
const mockMetadataGateway = {
  read: vi.fn(),
  startUpdate: vi.fn(),
};
const mockGetLicenses = vi.fn();
// The vocabulary is processed and cached once per module, so every test that
// loads it loads the same one.
const FIELDS_OF_SCIENCE = {
  hierarchy: [
    {
      ordinal: 1,
      code: "1",
      name: "NATURAL SCIENCES",
      children: [
        { ordinal: 1, code: "1.1", name: "MATHEMATICS" },
        {
          ordinal: 5,
          code: "1.5",
          name: "EARTH AND RELATED ENVIRONMENTAL SCIENCES",
        },
      ],
    },
  ],
};
const mockReadGlobalPermissions = vi.fn();
const mockPush = vi.fn();
const mockGetWorkflow = vi.fn();
const mockGetWorkflowConfig = vi.fn();
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

let mockPrincipalId: string | null = "account-a";
let mockDatasetId = "ds-1";
let mockHasToken = true;
let mockWorkflowStatus = 0;
// useApi builds its calls from the access token, so a new token for the same
// user hands the page new function identities. Tests swap these to model that.
let mockTokenCalls: {
  getDatasetById: (...args: unknown[]) => unknown;
  readGlobalPermissions: (...args: unknown[]) => unknown;
} = {
  getDatasetById: mockGetDatasetById,
  readGlobalPermissions: mockReadGlobalPermissions,
};
const refreshToken = () => {
  mockTokenCalls = {
    getDatasetById: (...args) => mockGetDatasetById(...args),
    readGlobalPermissions: (...args) => mockReadGlobalPermissions(...args),
  };
};
let metadataEditEnabled = true;
beforeEach(() => {
  metadataEditEnabled = true;
  window.localStorage.clear();
  window.sessionStorage.clear();
  mockPrincipalId = "account-a";
  mockDatasetId = "ds-1";
  mockHasToken = true;
  mockWorkflowStatus = 0;
  mockGetWorkflow.mockReset().mockImplementation(async (id) =>
    decodeProcessSnapshot({
      id,
      dataset: { id: mockDatasetId },
      status: mockWorkflowStatus,
    }),
  );
  mockGetWorkflowConfig.mockReset().mockResolvedValue({
    ok: true,
    value: { items: [] },
  });
  mockTokenCalls = {
    getDatasetById: mockGetDatasetById,
    readGlobalPermissions: mockReadGlobalPermissions,
  };
  mockGetDatasetById.mockReset();
  mockMetadataGateway.read.mockReset();
  mockMetadataGateway.startUpdate.mockReset();
  mockGetLicenses
    .mockReset()
    .mockResolvedValue([{ code: "cc-by-4.0", name: "CC BY 4.0" }]);
  mockPush.mockClear();
  mockGetFieldsOfScience.mockReset().mockResolvedValue(FIELDS_OF_SCIENCE);
  mockReadGlobalPermissions.mockReset().mockResolvedValue({
    evidence: { kind: "read", names: [], coverage: { kind: "exhaustive" } },
  });
});

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: mockDatasetId }),
  useRouter: () => ({ push: mockPush, back: vi.fn() }),
  usePathname: () => "/datasets/ds-1",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({
    hasToken: mockHasToken,
    sessionPrincipalId: mockHasToken ? mockPrincipalId : null,
    datasetPermissions: {
      auth: mockHasToken ? "available" : "unauthenticated",
      gateway: { readGlobalPermissions: mockTokenCalls.readGlobalPermissions },
      scope: mockPrincipalId
        ? {
            principalId: mockPrincipalId,
            gatewayOrigin: "https://gateway.example",
          }
        : null,
    },
    datasetMetadata: mockMetadataGateway,
    datasetOnboarding: {
      auth: mockHasToken ? "available" : "unauthenticated",
      scope:
        mockHasToken && mockPrincipalId
          ? {
              principalId: mockPrincipalId,
              gatewayOrigin: "https://gateway.example",
            }
          : null,
      gateway: {
        getProcess: mockGetWorkflow,
        getConfig: mockGetWorkflowConfig,
      },
    },
    getDatasetById: mockTokenCalls.getDatasetById,
    getFieldsOfScience: mockGetFieldsOfScience,
    getLicenses: mockGetLicenses,
    getCurrentUserContextGrants: mockGetCurrentUserContextGrants,
    downloadDatasetFile: vi.fn(),
  }),
}));

const mockLogError = vi.fn();
vi.mock("@/lib/logger", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/logger")>()),
  logError: (...args: unknown[]) => mockLogError(...args),
}));

vi.mock("@/contexts/FeatureFlagsContext", () => ({
  useFeatureFlag: (id: string) =>
    id === "datasetMetadataEdit" && metadataEditEnabled,
}));

vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => ({
    apiCollections: [],
    isLoadingApiCollections: false,
  }),
}));

it.each([false, true])(
  "offers the metadata dialog with the Gateway grant (flag: %s)",
  async (enabled) => {
    metadataEditEnabled = enabled;
    prepareMetadataEditor();
    render(<DatasetDetailsPage />);

    const sidebar = await screen.findByRole("complementary", {
      name: "Dataset permissions and actions",
    });
    expect(
      within(sidebar).getByRole("heading", { name: "Collections" }),
    ).toBeVisible();
    if (!enabled) {
      expect(
        within(sidebar).queryByRole("button", { name: "Edit metadata" }),
      ).toBeNull();
      return;
    }
    expect(
      within(sidebar).getByRole("heading", { name: "Metadata" }),
    ).toBeVisible();
    await userEvent.click(
      within(sidebar).getByRole("button", { name: "Edit metadata" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Edit metadata" });
    expect(
      await within(dialog).findByRole("textbox", { name: /Title/ }),
    ).toHaveValue("Coastal readings");
    expect(mockPush).not.toHaveBeenCalled();
  },
);

function prepareMetadataEditor() {
  mockDatasetId = "0d6f2a3c-1b44-4e9a-8f07-52c1a7d9e380";
  const dataset = {
    id: mockDatasetId,
    name: "Coastal readings",
    headline: "Daily readings",
    description: "Temperatures from coastal stations.",
    fieldOfScience: ["EARTH AND RELATED ENVIRONMENTAL SCIENCES"],
    keywords: ["ocean"],
    license: "cc-by-4.0",
    datePublished: "2024-06-18",
    language: ["en"],
    country: ["PL"],
    url: "",
    citeAs: "",
    permissions: ["editdataset"],
  };
  mockGetDatasetById.mockImplementation(async () => ({ ...dataset }));
  mockMetadataGateway.read.mockImplementation(async () => ({ ...dataset }));
  return dataset;
}

it("keeps the draft on denied workflow start and hides edit after the dialog closes", async () => {
  const dataset = prepareMetadataEditor();
  mockMetadataGateway.startUpdate.mockImplementation(async () => {
    dataset.permissions = ["BrowseDataset"];
    throw await readGatewayError(new Response("{}", { status: 403 }));
  });
  const user = userEvent.setup();
  render(<DatasetDetailsPage />);

  await user.click(
    await screen.findByRole("button", { name: "Edit metadata" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Edit metadata" });
  const title = await within(dialog).findByRole("textbox", { name: /Title/ });
  await user.clear(title);
  await user.type(title, "Unsaved title");
  await user.click(
    within(dialog).getByRole("button", { name: "Save changes" }),
  );

  expect(
    await within(dialog).findByText("You can't save changes to this dataset"),
  ).toBeInTheDocument();
  expect(title).toHaveValue("Unsaved title");
  expect(
    within(dialog).getByRole("button", { name: "Save changes" }),
  ).toBeDisabled();
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await user.click(screen.getByRole("button", { name: "Discard changes" }));

  await waitFor(() => {
    expect(screen.queryByRole("button", { name: "Edit metadata" })).toBeNull();
  });
  expect(
    screen.getByRole("heading", { name: "Coastal readings" }),
  ).toBeVisible();
});

it("shows a Gateway workflow validation error next to its field and keeps the draft", async () => {
  prepareMetadataEditor();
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
                message: "Enter a description accepted by Gateway.",
              },
            ],
          },
        },
        { status: 400 },
      ),
    "account-a",
  );
  mockMetadataGateway.startUpdate.mockImplementation(gateway.startUpdate);
  const user = userEvent.setup();
  render(<DatasetDetailsPage />);
  await user.click(
    await screen.findByRole("button", { name: "Edit metadata" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Edit metadata" });
  const title = await within(dialog).findByRole("textbox", { name: /Title/ });
  await user.clear(title);
  await user.type(title, "Unsaved title");
  await user.click(
    within(dialog).getByRole("button", { name: "Save changes" }),
  );
  expect(
    await within(dialog).findByText("Enter a description accepted by Gateway."),
  ).toBeInTheDocument();
  expect(title).toHaveValue("Unsaved title");
});

it("keeps the dialog open during a write and tracks the same workflow in a newly opened tab", async () => {
  const dataset = prepareMetadataEditor();
  const pendingWrite = deferred<string>();
  mockMetadataGateway.startUpdate.mockImplementation(async (update) => {
    const id = await pendingWrite.promise;
    Object.assign(dataset, update);
    return id;
  });
  const { unmount } = render(<DatasetDetailsPage />);
  await userEvent.click(
    await screen.findByRole("button", { name: "Edit metadata" }),
  );

  const dialog = await screen.findByRole("dialog", { name: "Edit metadata" });
  const title = await within(dialog).findByRole("textbox", { name: /Title/ });
  expect(
    within(dialog).getByRole("textbox", {
      name: "Reference String (Citation)",
    }),
  ).toBeVisible();
  await userEvent.clear(title);
  await userEvent.type(title, "Renamed coastal readings");
  await userEvent.click(
    within(dialog).getByRole("button", { name: "Save changes" }),
  );
  expect(mockMetadataGateway.startUpdate).toHaveBeenCalledTimes(1);
  expect(within(dialog).getByText("Saving dataset metadata")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  expect(dialog).toBeVisible();
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();

  await act(async () => pendingWrite.resolve("metadata-run"));
  const progress = await screen.findByRole("dialog", {
    name: "Metadata update progress",
  });
  expect(
    within(progress).queryByRole("button", { name: "Save changes" }),
  ).toBeNull();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "Edit metadata" })).toBeNull();
  expect(mockGetDatasetById).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole("button", { name: "View progress" }));
  expect(
    screen.getByRole("dialog", { name: "Metadata update progress" }),
  ).toBeVisible();
  expect(mockMetadataGateway.startUpdate).toHaveBeenCalledTimes(1);
  expect(mockGetWorkflow).toHaveBeenCalledOnce();

  await userEvent.keyboard("{Escape}");
  unmount();
  window.sessionStorage.clear();
  const secondTab = render(<DatasetDetailsPage />);
  expect(
    await screen.findByRole("button", { name: "View progress" }),
  ).toBeVisible();
  expect(screen.queryByRole("button", { name: "Edit metadata" })).toBeNull();
  expect(mockMetadataGateway.startUpdate).toHaveBeenCalledTimes(1);
  expect(mockGetWorkflow).toHaveBeenCalledTimes(2);

  secondTab.unmount();
  mockPrincipalId = "account-b";
  render(<DatasetDetailsPage />);
  expect(
    await screen.findByRole("button", { name: "Edit metadata" }),
  ).toBeVisible();
  expect(mockGetWorkflow).toHaveBeenCalledTimes(2);
});

it("allows users to dismiss a process reference the Gateway can no longer find", async () => {
  const dataset = prepareMetadataEditor();
  const storageKey = `metadata-update:${JSON.stringify(["https://gateway.example", mockPrincipalId, dataset.id])}`;
  window.localStorage.setItem(storageKey, "missing-workflow");
  mockGetWorkflow.mockResolvedValue({
    ok: false,
    failure: { kind: "unavailable-reference" },
  });
  const user = userEvent.setup();
  render(<DatasetDetailsPage />);

  await user.click(
    await screen.findByRole("button", { name: "View progress" }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Dismiss progress" }),
  );

  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Edit metadata" })).toBeVisible();
  expect(window.localStorage.getItem(storageKey)).toBeNull();
  expect(mockMetadataGateway.startUpdate).not.toHaveBeenCalled();
});

it("observes an update started in another tab without polling an idle dataset", async () => {
  const dataset = prepareMetadataEditor();
  render(<DatasetDetailsPage />);
  expect(
    await screen.findByRole("button", { name: "Edit metadata" }),
  ).toBeVisible();
  expect(mockGetWorkflow).not.toHaveBeenCalled();

  const storageKey = `metadata-update:${JSON.stringify(["https://gateway.example", mockPrincipalId, dataset.id])}`;
  window.localStorage.setItem(storageKey, "workflow-from-another-tab");
  fireEvent(
    window,
    new StorageEvent("storage", {
      key: storageKey,
      newValue: "workflow-from-another-tab",
      storageArea: window.localStorage,
    }),
  );
  expect(
    await screen.findByRole("button", { name: "View progress" }),
  ).toBeVisible();
  const status = await screen.findByRole("status", { name: "Metadata update" });
  await waitFor(() => expect(status).toHaveTextContent("Update in progress"));
  expect(screen.queryByRole("button", { name: "Edit metadata" })).toBeNull();
  expect(mockGetWorkflow).toHaveBeenCalledOnce();
});

it("keeps an open draft when another tab starts an update", async () => {
  const dataset = prepareMetadataEditor();
  render(<DatasetDetailsPage />);
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "Edit metadata" }),
  );
  const title = await screen.findByRole("textbox", { name: /Title/ });
  await user.type(title, " draft");

  const storageKey = `metadata-update:${JSON.stringify(["https://gateway.example", mockPrincipalId, dataset.id])}`;
  window.localStorage.setItem(storageKey, "workflow-from-another-tab");
  fireEvent(
    window,
    new StorageEvent("storage", {
      key: storageKey,
      newValue: "workflow-from-another-tab",
      storageArea: window.localStorage,
    }),
  );

  expect(title).toHaveValue("Coastal readings draft");
  expect(mockGetWorkflow).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await user.click(screen.getByRole("button", { name: "Discard changes" }));
  expect(
    await screen.findByRole("button", { name: "View progress" }),
  ).toBeVisible();
  expect(mockMetadataGateway.startUpdate).not.toHaveBeenCalled();
});

it.each([false, true])(
  "tracks a restored workflow with the dialog closed (refresh fails: %s)",
  async (refreshFails) => {
    vi.useFakeTimers();
    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("visible");
    try {
      const dataset = prepareMetadataEditor();
      window.sessionStorage.setItem(
        `metadata-update:${JSON.stringify(["https://gateway.example", mockPrincipalId, dataset.id])}`,
        "metadata-run",
      );
      render(<DatasetDetailsPage />);
      await act(async () => {});

      const status = screen.getByRole("status", { name: "Metadata update" });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(status).toHaveTextContent("Update in progress");
      expect(mockGetWorkflow).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "View progress" }));
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(mockGetWorkflow).toHaveBeenCalledTimes(1);

      dataset.name = "Updated coastal readings";
      if (refreshFails) {
        mockGetDatasetById.mockRejectedValueOnce(
          Object.assign(new Error("Offline"), { status: 503 }),
        );
      }
      mockWorkflowStatus = 2;
      visibility.mockReturnValue("hidden");
      fireEvent(document, new Event("visibilitychange"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(DEFAULT_MONITORING_TIMING.intervalMs);
      });
      expect(mockGetWorkflow).toHaveBeenCalledTimes(1);
      expect(mockGetDatasetById).toHaveBeenCalledOnce();

      visibility.mockReturnValue("visible");
      fireEvent(document, new Event("visibilitychange"));
      await act(async () => {});
      expect(status).toHaveTextContent("Update complete");
      expect(
        screen.getByRole("heading", {
          name: refreshFails ? "Coastal readings" : dataset.name,
        }),
      ).toBeVisible();
      expect(mockGetWorkflow).toHaveBeenCalledTimes(2);
      expect(mockGetWorkflowConfig).toHaveBeenCalledTimes(1);
      expect(mockGetDatasetById).toHaveBeenCalledTimes(2);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(mockGetWorkflow).toHaveBeenCalledTimes(2);
      expect(mockGetDatasetById).toHaveBeenCalledTimes(2);
    } finally {
      visibility.mockRestore();
      vi.useRealTimers();
    }
  },
);

it("allows corrected metadata after a workflow failure and retains failure progress if the edit is cancelled", async () => {
  const dataset = prepareMetadataEditor();
  mockMetadataGateway.startUpdate.mockImplementationOnce(async () => {
    dataset.name = "Title stored before the linking failure";
    return "failed-metadata-run";
  });
  mockMetadataGateway.startUpdate.mockResolvedValueOnce("second-metadata-run");
  const user = userEvent.setup();
  render(<DatasetDetailsPage />);
  await user.click(
    await screen.findByRole("button", { name: "Edit metadata" }),
  );
  const title = await screen.findByRole("textbox", { name: /Title/ });
  await user.clear(title);
  await user.type(title, "Title stored before the linking failure");
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  const progress = await screen.findByRole("dialog", {
    name: "Metadata update progress",
  });
  expect(
    within(progress).queryByRole("button", { name: "Edit metadata" }),
  ).toBeNull();
  expect(
    within(progress).queryByRole("button", { name: "Save changes" }),
  ).toBeNull();

  mockWorkflowStatus = 1;
  await user.click(
    within(progress).getByRole("button", { name: "Refresh status" }),
  );
  await user.click(
    await within(progress).findByRole("button", { name: "Edit metadata" }),
  );
  const editor = await screen.findByRole("dialog", { name: "Edit metadata" });
  expect(
    await within(editor).findByRole("textbox", { name: /Title/ }),
  ).toHaveValue(dataset.name);
  await user.click(within(editor).getByRole("button", { name: "Cancel" }));

  expect(
    screen.getByRole("status", { name: "Metadata update" }),
  ).toHaveTextContent("Update failed");
  expect(screen.queryByRole("button", { name: "Edit metadata" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "View progress" }));
  const failedProgress = await screen.findByRole("dialog", {
    name: "Metadata update progress",
  });
  await user.click(
    within(failedProgress).getByRole("button", { name: "Edit metadata" }),
  );
  const correctedTitle = await screen.findByRole("textbox", { name: /Title/ });
  await user.clear(correctedTitle);
  await user.type(correctedTitle, "Corrected title");
  mockWorkflowStatus = 0;
  await user.click(screen.getByRole("button", { name: "Save changes" }));

  expect(
    await screen.findByRole("dialog", { name: "Metadata update progress" }),
  ).toBeVisible();
  expect(mockMetadataGateway.startUpdate).toHaveBeenCalledTimes(2);
  expect(mockMetadataGateway.startUpdate).toHaveBeenLastCalledWith(
    expect.objectContaining({ name: "Corrected title" }),
    expect.any(AbortSignal),
  );
});

it("keeps the metadata edit action hidden without a Gateway edit grant", async () => {
  const dataset = prepareMetadataEditor();
  dataset.permissions = ["browsedataset"];
  window.sessionStorage.setItem(
    `metadata-update:${JSON.stringify(["https://gateway.example", mockPrincipalId, dataset.id])}`,
    "metadata-run",
  );
  render(<DatasetDetailsPage />);

  expect(
    await screen.findByRole("heading", { name: "Coastal readings" }),
  ).toBeVisible();
  expect(screen.queryByRole("button", { name: "Edit metadata" })).toBeNull();
  expect(mockMetadataGateway.read).not.toHaveBeenCalled();
  expect(mockGetWorkflow).not.toHaveBeenCalled();
  expect(mockGetWorkflowConfig).not.toHaveBeenCalled();
});

it("refreshes the details when a workflow may have started but the receipt was lost", async () => {
  const dataset = prepareMetadataEditor();
  const user = userEvent.setup();
  mockMetadataGateway.startUpdate.mockImplementation(async (update) => {
    Object.assign(dataset, update);
    throw new Error("Offline");
  });
  render(<DatasetDetailsPage />);

  await user.click(
    await screen.findByRole("button", { name: "Edit metadata" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Edit metadata" });
  const title = await within(dialog).findByRole("textbox", { name: /Title/ });
  await user.type(title, " 2026");
  await user.click(
    within(dialog).getByRole("button", { name: "Save changes" }),
  );
  expect(
    await within(dialog).findByText(
      "We couldn't confirm that the update started",
    ),
  ).toBeVisible();

  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await user.click(screen.getByRole("button", { name: "Discard changes" }));
  expect(
    await screen.findByRole("heading", { name: "Coastal readings 2026" }),
  ).toBeVisible();
  expect(mockMetadataGateway.startUpdate).toHaveBeenCalledTimes(1);
});

it("keeps the draft in the same dialog on a same-principal token refresh", async () => {
  prepareMetadataEditor();
  const { rerender } = render(<DatasetDetailsPage />);
  await userEvent.click(
    await screen.findByRole("button", { name: "Edit metadata" }),
  );
  const dialog = await screen.findByRole("dialog", { name: "Edit metadata" });
  const title = await within(dialog).findByRole("textbox", { name: /Title/ });
  await userEvent.type(title, " 2026");
  const reads = mockMetadataGateway.read.mock.calls.length;

  refreshToken();
  rerender(<DatasetDetailsPage />);

  expect(dialog).toBeVisible();
  expect(title).toHaveValue("Coastal readings 2026");
  expect(mockMetadataGateway.read).toHaveBeenCalledTimes(reads);
  expect(mockMetadataGateway.startUpdate).not.toHaveBeenCalled();
});

it("keeps metadata edits until the user confirms that they want to discard them", async () => {
  prepareMetadataEditor();
  render(<DatasetDetailsPage />);

  const edit = await screen.findByRole("button", { name: "Edit metadata" });
  await userEvent.click(edit);
  const dialog = screen.getByRole("dialog", { name: "Edit metadata" });
  const title = await within(dialog).findByRole("textbox", { name: /Title/ });
  await userEvent.type(title, " 2026");
  const cancel = within(dialog).getByRole("button", { name: "Cancel" });
  await userEvent.click(cancel);

  const confirmation = screen.getByRole("dialog", {
    name: "Discard unsaved changes?",
  });
  const keepEditing = within(confirmation).getByRole("button", {
    name: "Keep editing",
  });
  await waitFor(() => expect(keepEditing).toHaveFocus());
  await userEvent.click(keepEditing);
  expect(title).toHaveValue("Coastal readings 2026");
  expect(cancel).toHaveFocus();

  await userEvent.click(cancel);
  await userEvent.click(
    screen.getByRole("button", { name: "Discard changes" }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(mockMetadataGateway.startUpdate).not.toHaveBeenCalled();

  await userEvent.click(edit);
  expect(await screen.findByRole("textbox", { name: /Title/ })).toHaveValue(
    "Coastal readings",
  );
});

vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/CreateCollectionModal", () => ({ default: () => null }));

vi.mock(
  "@/components/DatasetDetailsPage/DatasetRecommendationsSection/DatasetRecommendationsSection",
  () => ({ default: () => null }),
);

import DatasetDetailsPage from "./page";

const datasetPayload = (permissions: unknown) => ({
  id: "ds-1",
  name: "Sea surface temperature",
  description: "A dataset",
  ...(permissions === undefined ? {} : { permissions }),
});

const renderPage = async () => {
  render(<DatasetDetailsPage />);
  await waitFor(() =>
    expect(screen.getByText("Your permissions")).toBeInTheDocument(),
  );
};

/**
 * Scope assertions to one sidebar section: the page header carries its own
 * "Edit" button, and a chip is only meaningful where it is rendered.
 */
const section = (title: string) => {
  const heading = screen.getByRole("heading", { level: 3, name: title });
  return heading.closest("[data-part=row]")?.parentElement as HTMLElement;
};
const permissions = () => within(section("Your permissions"));

describe("dataset details page headline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrentUserContextGrants.mockResolvedValue([]);
  });

  it("requests the headline field from the Gateway", async () => {
    mockGetDatasetById.mockResolvedValue(datasetPayload(["browsedataset"]));
    await renderPage();
    expect(mockGetDatasetById).toHaveBeenCalledWith(
      "ds-1",
      expect.arrayContaining(["headline"]),
      expect.objectContaining({ principalId: "account-a" }),
    );
  });
  it("shows the returned headline separately from the full description", async () => {
    mockGetDatasetById.mockResolvedValue({
      ...datasetPayload(["browsedataset"]),
      headline: "Short ocean measurements summary",
    });
    await renderPage();
    expect(
      screen.getByText("Short ocean measurements summary"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("A dataset")).toHaveLength(1);
  });

  it.each([
    "Sea surface temperature",
    "A dataset",
    "  Sea surface temperature  ",
    "  A dataset  ",
  ])(
    "hides a headline duplicating the name or description: %s",
    async (headline) => {
      mockGetDatasetById.mockResolvedValue({
        ...datasetPayload(["browsedataset"]),
        headline,
      });
      await renderPage();
      expect(screen.queryByText("Sea surface temperature")).toBe(
        screen.getByRole("heading", {
          level: 1,
          name: "Sea surface temperature",
        }),
      );
      expect(screen.getAllByText("A dataset")).toHaveLength(1);
    },
  );

  it.each([undefined, null, "", "  ", 42, { text: "Unexpected value" }])(
    "does not invent a headline for missing or invalid data: %j",
    async (headline) => {
      mockGetDatasetById.mockResolvedValue({
        ...datasetPayload(["browsedataset"]),
        headline,
      });
      await renderPage();
      expect(screen.queryByText("Sea surface temperature")).toBe(
        screen.getByRole("heading", {
          level: 1,
          name: "Sea surface temperature",
        }),
      );
      expect(screen.getAllByText("A dataset")).toHaveLength(1);
    },
  );

  it.each([undefined, null, "", "  "])(
    "keeps a distinct headline when the full description is absent: %j",
    async (description) => {
      mockGetDatasetById.mockResolvedValue({
        ...datasetPayload(["browsedataset"]),
        name: "  Sea surface temperature  ",
        headline: "  Short ocean measurements summary  ",
        description,
      });
      await renderPage();
      expect(
        screen.getByText("Short ocean measurements summary"),
      ).toBeInTheDocument();
      expect(screen.queryByText("No description")).not.toBeInTheDocument();
    },
  );
});

describe("dataset details page fields of science", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearVocabularyCache();
    mockGetCurrentUserContextGrants.mockResolvedValue([]);
  });

  /** The Fields of science value: its chips or their placeholder. */
  const fields = () =>
    within(
      screen.getByText("Fields of science", { selector: "dt" })
        .nextElementSibling as HTMLElement,
    );

  it("shows stored codes and names by readable name, once each", async () => {
    mockGetDatasetById.mockResolvedValue({
      ...datasetPayload(["browsedataset"]),
      fieldOfScience: [
        "1.1",
        "MATHEMATICS",
        "EARTH AND RELATED ENVIRONMENTAL SCIENCES",
        "dataset-test-A",
      ],
    });
    await renderPage();

    expect(fields().getAllByText("Mathematics")).toHaveLength(1);
    expect(
      fields().getByText("Earth and related environmental sciences"),
    ).toBeInTheDocument();
    expect(fields().getByText("dataset-test-A")).toBeInTheDocument();
    expect(fields().queryByText("1.1")).not.toBeInTheDocument();
    expect(fields().queryByText("MATHEMATICS")).not.toBeInTheDocument();
  });

  const loadingFields = () =>
    screen.queryByRole("status", { name: "Loading fields of science" });

  it("shows the dataset with a placeholder for fields of science until the names arrive", async () => {
    const vocabulary = deferred<typeof FIELDS_OF_SCIENCE>();
    mockGetFieldsOfScience.mockReturnValue(vocabulary.promise);
    mockGetDatasetById.mockResolvedValue({
      ...datasetPayload(["browsedataset"]),
      fieldOfScience: ["1.1"],
    });
    await renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Sea surface temperature",
      }),
    ).toBeInTheDocument();
    expect(loadingFields()).toBeInTheDocument();
    expect(fields().queryByText("1.1")).not.toBeInTheDocument();

    await act(async () => vocabulary.resolve(FIELDS_OF_SCIENCE));

    expect(loadingFields()).not.toBeInTheDocument();
    expect(fields().getByText("Mathematics")).toBeInTheDocument();
    expect(fields().queryByText("1.1")).not.toBeInTheDocument();
  });

  it("shows no fields-of-science placeholder for a dataset without fields", async () => {
    mockGetFieldsOfScience.mockReturnValue(new Promise(() => {}));
    mockGetDatasetById.mockResolvedValue({
      ...datasetPayload(["browsedataset"]),
      fieldOfScience: [],
    });
    await renderPage();

    expect(loadingFields()).not.toBeInTheDocument();
    expect(
      screen.queryByText("Fields of science", { selector: "dt" }),
    ).not.toBeInTheDocument();
  });

  it("shows stored values as stored when the vocabulary comes back empty", async () => {
    mockGetFieldsOfScience.mockResolvedValue({ hierarchy: [] });
    mockGetDatasetById.mockResolvedValue({
      ...datasetPayload(["browsedataset"]),
      fieldOfScience: ["1.1"],
    });
    await renderPage();

    expect(loadingFields()).not.toBeInTheDocument();
    expect(fields().getByText("1.1")).toBeInTheDocument();
  });

  it("shows stored values as stored when the vocabulary cannot be loaded", async () => {
    mockGetFieldsOfScience.mockRejectedValue(new Error("503"));
    mockGetDatasetById.mockResolvedValue({
      ...datasetPayload(["browsedataset"]),
      fieldOfScience: ["1.1"],
    });
    await renderPage();

    expect(loadingFields()).not.toBeInTheDocument();
    expect(fields().getByText("1.1")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Sea surface temperature",
      }),
    ).toBeInTheDocument();
    expect(mockLogError).toHaveBeenCalledWith(
      "Failed to fetch fields of science",
      expect.any(Error),
    );
  });

  it("uses a vocabulary loaded earlier in the session without asking again", async () => {
    await loadFieldsOfScience(async () => FIELDS_OF_SCIENCE);
    mockGetFieldsOfScience.mockRejectedValue(new Error("503"));
    mockGetDatasetById.mockResolvedValue({
      ...datasetPayload(["browsedataset"]),
      fieldOfScience: ["1.1"],
    });
    await renderPage();

    expect(fields().getByText("Mathematics")).toBeInTheDocument();
    expect(mockGetFieldsOfScience).not.toHaveBeenCalled();
  });
});

describe("dataset details page – caller permissions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrentUserContextGrants.mockResolvedValue([]);
  });

  it("requests the permission name the Gateway actually declares", async () => {
    mockGetDatasetById.mockResolvedValue(datasetPayload(["browsedataset"]));
    await renderPage();

    const requestedFields = mockGetDatasetById.mock.calls[0][1] as string[];
    expect(requestedFields).toContain("permissions.downloadDatasetFile");
    expect(requestedFields).not.toContain("permissions.downloadDataset");
  });

  it("displays the permissions carried by a real permission array", async () => {
    mockGetDatasetById.mockResolvedValue(
      datasetPayload(["browsedataset", "editdataset", "downloaddatasetfile"]),
    );
    await renderPage();

    expect(permissions().getByText("Browse")).toBeInTheDocument();
    expect(permissions().getByText("Edit")).toBeInTheDocument();
    expect(permissions().getByText("Download")).toBeInTheDocument();
    expect(screen.queryByText("Viewer")).not.toBeInTheDocument();
  });

  it("does not present Browse as evidence that the dataset is public", async () => {
    mockGetDatasetById.mockResolvedValue(
      datasetPayload(["browsedataset", "editdataset"]),
    );
    await renderPage();

    expect(screen.queryByText("Sharing not verified")).not.toBeInTheDocument();
    expect(screen.queryByText("Open Access")).not.toBeInTheDocument();
    expect(screen.queryByText("Restricted")).not.toBeInTheDocument();
  });

  it("shows no permissions rather than an invented role for an empty read", async () => {
    mockGetDatasetById.mockResolvedValue(datasetPayload([]));
    await renderPage();

    expect(permissions().getByText("No permissions shown")).toBeInTheDocument();
    expect(screen.queryByText("Viewer")).not.toBeInTheDocument();
  });

  it("says permissions are unavailable when the payload carries no evidence", async () => {
    mockGetDatasetById.mockResolvedValue(datasetPayload(undefined));
    await renderPage();

    expect(
      permissions().getByText("Permissions unavailable"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Viewer")).not.toBeInTheDocument();
    expect(screen.queryByText("Sharing not verified")).not.toBeInTheDocument();
  });

  it("says permissions are unavailable for a malformed permission payload", async () => {
    mockGetDatasetById.mockResolvedValue(datasetPayload([null, 7]));
    await renderPage();

    expect(
      permissions().getByText("Permissions unavailable"),
    ).toBeInTheDocument();
  });

  it("still displays the legacy boolean object shape", async () => {
    mockGetDatasetById.mockResolvedValue(
      datasetPayload({
        browseDataset: true,
        editDataset: true,
        downloadDatasetFile: false,
      }),
    );
    await renderPage();

    expect(permissions().getByText("Browse")).toBeInTheDocument();
    expect(permissions().getByText("Edit")).toBeInTheDocument();
    expect(permissions().queryByText("Download")).not.toBeInTheDocument();
    expect(screen.queryByText("Sharing not verified")).not.toBeInTheDocument();
  });
});

describe("dataset details page – existing management entry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["grant manager", ["addusertocontextgrantgroup"], [], true],
    ["revoke manager", ["removeuserfromcontextgrantgroup"], [], true],
    ["global administrator", [], ["AddUserToContextGrantGroup"], true],
    ["browser", ["browsedataset"], [], false],
    ["unknown", undefined, [], false],
    ["legacy label", ["managedataset"], [], false],
  ])(
    "uses actual permission evidence for %s",
    async (_name, granted, global, canManage) => {
      mockGetDatasetById.mockResolvedValue(datasetPayload(granted));
      mockReadGlobalPermissions.mockResolvedValue({
        evidence: {
          kind: "read",
          names: global,
          coverage: { kind: "exhaustive" },
        },
      });
      await renderPage();
      expect(Boolean(screen.queryByRole("button", { name: /^manage$/i }))).toBe(
        canManage,
      );
      expect(mockGetCurrentUserContextGrants).not.toHaveBeenCalled();
      expect(mockReadGlobalPermissions).toHaveBeenCalledTimes(1);
      expect(mockGetDatasetById).toHaveBeenCalledTimes(1);
    },
  );
});

describe("dataset details page citation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrentUserContextGrants.mockResolvedValue([]);
  });

  it("requests citeAs and displays and copies the returned citation", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    const citeAs = "Marine Institute (2026). Sea surface temperature.";
    mockGetDatasetById.mockImplementation(async (_id, fields: string[]) => ({
      ...datasetPayload(["browsedataset"]),
      ...(fields.includes("citeAs") ? { citeAs } : {}),
    }));

    await renderPage();

    expect(mockGetDatasetById).toHaveBeenCalledWith(
      "ds-1",
      expect.arrayContaining(["citeAs"]),
      expect.anything(),
    );
    expect(mockGetDatasetById.mock.calls[0][1]).not.toContain("citation");
    expect(screen.getByRole("heading", { name: "Citation" })).toBeVisible();
    expect(screen.getByText(citeAs)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Copy citation" }));
    expect(writeText).toHaveBeenCalledWith(citeAs);
  });

  it.each([
    ["missing", {}],
    ["null", { citeAs: null }],
    ["empty", { citeAs: "" }],
    ["legacy only", { citation: "Unsupported citation" }],
  ])("omits the Citation section for a %s citeAs", async (_name, metadata) => {
    mockGetDatasetById.mockResolvedValue({
      ...datasetPayload(["browsedataset"]),
      ...metadata,
    });
    await renderPage();
    expect(
      screen.queryByRole("heading", { name: "Citation" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Copy citation" }),
    ).not.toBeInTheDocument();
  });

  it("uses citeAs when an unsupported citation field is also returned", async () => {
    mockGetDatasetById.mockResolvedValue({
      ...datasetPayload(["browsedataset"]),
      citeAs: "Gateway citation",
      citation: "Unsupported citation",
    });
    await renderPage();
    expect(screen.getByText("Gateway citation")).toBeVisible();
    expect(screen.queryByText("Unsupported citation")).not.toBeInTheDocument();
  });
});

describe("profile metadata composition", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrentUserContextGrants.mockResolvedValue([]);
  });

  it("keeps valid PDF and user metadata when graph siblings are malformed", async () => {
    mockGetDatasetById.mockResolvedValue({
      ...datasetPayload(["browsedataset"]),
      profileRaw: {
        nodes: [
          null,
          false,
          [],
          { id: 12, labels: "cr:FileObject", properties: [] },
          {
            id: "pdf",
            labels: ["cr:FileObject"],
            properties: {
              encodingFormat: "application/pdf",
              contentSize: "140048 B",
            },
          },
        ],
        edges: [null, false, { from: {}, to: [], labels: "field" }],
      },
    });
    await renderPage();
    expect(screen.getByText("PDF", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("A dataset")).toBeInTheDocument();
  });
});

describe("dataset request owner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrentUserContextGrants.mockResolvedValue([]);
  });

  it("does not retain A's dataset when B is forbidden on the same dataset", async () => {
    mockGetDatasetById
      .mockResolvedValueOnce({
        ...datasetPayload(["browsedataset"]),
        name: "Account A data",
      })
      .mockRejectedValueOnce(new Error("Forbidden"));
    const { rerender } = render(<DatasetDetailsPage />);
    await screen.findByRole("heading", { name: "Account A data" });
    mockPrincipalId = "account-b";
    rerender(<DatasetDetailsPage />);
    expect(
      screen.queryByRole("heading", { name: "Account A data" }),
    ).not.toBeInTheDocument();
    await screen.findAllByText("We couldn't load this dataset.");
    expect(mockGetDatasetById).toHaveBeenCalledTimes(2);
  });
});

it.each(["account", "dataset", "sign-out", "missing-principal"])(
  "rejects late dataset responses after %s changes",
  async (change) => {
    vi.clearAllMocks();
    mockGetCurrentUserContextGrants.mockResolvedValue([]);
    const pending = deferred<unknown>();
    mockGetDatasetById
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({
        ...datasetPayload(["browsedataset"]),
        name: "Current dataset",
      });
    const { rerender } = render(<DatasetDetailsPage />);
    await waitFor(() => expect(mockGetDatasetById).toHaveBeenCalledTimes(1));
    if (change === "account") mockPrincipalId = "account-b";
    if (change === "dataset") mockDatasetId = "ds-2";
    if (change === "sign-out") mockHasToken = false;
    if (change === "missing-principal") mockPrincipalId = null;
    rerender(<DatasetDetailsPage />);
    if (change === "account" || change === "dataset")
      await screen.findByRole("heading", { name: "Current dataset" });
    else
      expect(
        screen.getByRole("heading", { name: "Authentication required" }),
      ).toBeInTheDocument();
    await act(async () =>
      pending.resolve({
        ...datasetPayload(["browsedataset"]),
        name: "Stale dataset",
      }),
    );
    expect(
      screen.queryByRole("heading", { name: "Stale dataset" }),
    ).not.toBeInTheDocument();
  },
);

it("requests supported metadata and does not fabricate an updated date", async () => {
  vi.clearAllMocks();
  mockGetCurrentUserContextGrants.mockResolvedValue([]);
  mockGetDatasetById.mockResolvedValue(datasetPayload(["browsedataset"]));
  await renderPage();
  const fields = mockGetDatasetById.mock.calls[0][1];
  expect(fields).not.toContain("mimeType");
  expect(fields).not.toContain("size");
  expect(fields).not.toContain("lastUpdated");
  expect(fields).not.toContain("collections.datasetCount");
  expect(fields).toEqual(
    expect.arrayContaining(["profileRaw", "datePublished"]),
  );
  expect(screen.queryByText("2024-01-01")).not.toBeInTheDocument();
  expect(screen.queryByText("Last updated")).not.toBeInTheDocument();
});

it("does not flash a previous read before effects after signing back in", async () => {
  vi.clearAllMocks();
  mockGetCurrentUserContextGrants.mockResolvedValue([]);
  mockGetDatasetById
    .mockResolvedValueOnce({
      ...datasetPayload(["browsedataset"]),
      name: "Previous authenticated read",
    })
    .mockReturnValueOnce(new Promise(() => {}));
  const committed: string[] = [];
  function ObserveCommittedPage() {
    useLayoutEffect(() => {
      committed.push(document.body.textContent ?? "");
    });
    return <DatasetDetailsPage />;
  }
  const { rerender } = render(<ObserveCommittedPage />);
  await screen.findByRole("heading", { name: "Previous authenticated read" });
  mockHasToken = false;
  rerender(<ObserveCommittedPage />);
  mockHasToken = true;
  rerender(<ObserveCommittedPage />);
  expect(committed.at(-1)).not.toContain("Previous authenticated read");
});

it("shows profiler output below author metadata without replacing either source", async () => {
  vi.clearAllMocks();
  mockGetCurrentUserContextGrants.mockResolvedValue([]);
  mockGetDatasetById.mockResolvedValue({
    ...datasetPayload(["browsedataset"]),
    keywords: ["Author keyword"],
    profileRaw: {
      nodes: [
        {
          id: "record",
          labels: ["cr:RecordSet"],
          properties: {
            summary: "Generated nursing overview",
            keywords: ["Generated keyword"],
          },
        },
      ],
    },
  });
  await renderPage();
  // Linked to no file, so it stays under Other summaries.
  const other = screen.getByRole("region", { name: /Other summaries/ });
  expect(other).toHaveTextContent("Generated nursing overview");
  expect(other).toHaveTextContent("Generated keyword");
  expect(screen.getByText("A dataset")).toBeInTheDocument();
  expect(screen.getByText("Author keyword")).toBeInTheDocument();
});

it.each([
  [404, "Dataset not found."],
  [403, "You don't have access to this dataset."],
  [500, "We couldn't load this dataset."],
])("distinguishes page HTTP %s once", async (status, message) => {
  mockGetDatasetById.mockRejectedValueOnce(
    Object.assign(new Error("private error body"), { status }),
  );
  render(<DatasetDetailsPage />);
  expect(
    await screen.findByRole("heading", { name: String(message) }),
  ).toBeInTheDocument();
  expect(screen.getAllByText(String(message))).toHaveLength(1);
  expect(screen.queryByText("private error body")).not.toBeInTheDocument();
});
it("offers retry only for a failed request and recovers the dataset", async () => {
  mockGetCurrentUserContextGrants.mockResolvedValue([]);
  mockGetDatasetById
    .mockRejectedValueOnce(Object.assign(new Error("offline"), { status: 500 }))
    .mockResolvedValueOnce(datasetPayload(["browsedataset"]));
  render(<DatasetDetailsPage />);
  await userEvent.click(
    await screen.findByRole("button", { name: "Try again" }),
  );
  expect(
    await screen.findByRole("heading", { name: "Sea surface temperature" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Try again" }),
  ).not.toBeInTheDocument();
});

it("requests browse, search, download and management in the single dataset read", async () => {
  mockGetDatasetById.mockResolvedValue(
    datasetPayload(["browsedataset", "searchdataset", "downloaddatasetfile"]),
  );
  await renderPage();
  expect(mockGetDatasetById).toHaveBeenCalledTimes(1);
  expect(mockGetDatasetById.mock.calls[0][1]).toEqual(
    expect.arrayContaining([
      "permissions.browseDataset",
      "permissions.searchDataset",
      "permissions.downloadDatasetFile",
      "permissions.addUserToContextGrantGroup",
      "permissions.removeUserFromContextGrantGroup",
    ]),
  );
  expect(permissions().getByText("Browse")).toBeInTheDocument();
  expect(permissions().getByText("Search")).toBeInTheDocument();
  expect(permissions().getByText("Download")).toBeInTheDocument();
  expect(mockReadGlobalPermissions).toHaveBeenCalledTimes(1);
  expect(mockGetCurrentUserContextGrants).not.toHaveBeenCalled();
});

it.each([false, true])(
  "keeps metadata and uses context evidence when global read fails (manager=%s)",
  async (manager) => {
    mockGetDatasetById.mockResolvedValue(
      datasetPayload(
        manager ? ["addusertocontextgrantgroup"] : ["browsedataset"],
      ),
    );
    mockReadGlobalPermissions.mockRejectedValue(new Error("offline"));
    await renderPage();
    expect(Boolean(screen.queryByRole("button", { name: /^manage$/i }))).toBe(
      manager,
    );
    expect(mockGetDatasetById).toHaveBeenCalledTimes(1);
  },
);

it.each([{ kind: "failed" }, { kind: "not-read" }])(
  "hides management without positive evidence when global evidence is %j",
  async (evidence) => {
    mockGetDatasetById.mockResolvedValue(datasetPayload(["browsedataset"]));
    mockReadGlobalPermissions.mockResolvedValue({ evidence });
    await renderPage();
    expect(
      screen.queryByRole("button", { name: /^manage$/i }),
    ).not.toBeInTheDocument();
  },
);

it("ignores a late global manager response after the account changes", async () => {
  const oldGlobal = deferred<unknown>();
  mockGetDatasetById.mockResolvedValue(datasetPayload(["browsedataset"]));
  mockReadGlobalPermissions.mockReturnValueOnce(oldGlobal.promise);
  const { rerender } = render(<DatasetDetailsPage />);
  await waitFor(() =>
    expect(mockReadGlobalPermissions).toHaveBeenCalledTimes(1),
  );
  const oldSignal = mockReadGlobalPermissions.mock.calls[0][0] as AbortSignal;
  mockPrincipalId = "account-b";
  rerender(<DatasetDetailsPage />);
  await screen.findByText("Your permissions");
  expect(oldSignal.aborted).toBe(true);
  await act(async () =>
    oldGlobal.resolve({
      evidence: {
        kind: "read",
        names: ["AddUserToContextGrantGroup"],
        coverage: { kind: "exhaustive" },
      },
    }),
  );
  expect(
    screen.queryByRole("button", { name: /^manage$/i }),
  ).not.toBeInTheDocument();
});

/** Records whether the loading state is ever shown, between any two renders. */
const watchForLoadingState = () => {
  let seen = false;
  const check = () => {
    if (document.body.textContent?.includes("Loading dataset...")) seen = true;
  };
  const observer = new MutationObserver(check);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  return () => {
    check();
    observer.takeRecords();
    observer.disconnect();
    return seen;
  };
};

describe("token refresh (DE01)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCurrentUserContextGrants.mockResolvedValue([]);
  });

  it("keeps the loaded page without asking for the dataset again", async () => {
    mockGetDatasetById.mockResolvedValue(datasetPayload(["browsedataset"]));
    const { rerender } = render(<DatasetDetailsPage />);
    const heading = await screen.findByRole("heading", {
      level: 1,
      name: "Sea surface temperature",
    });
    const stopWatching = watchForLoadingState();

    refreshToken();
    rerender(<DatasetDetailsPage />);
    await act(async () => {});

    expect(stopWatching()).toBe(false);
    // The same element proves the content was not remounted, so the file
    // selection, tab and scroll held in it survive.
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Sea surface temperature",
      }),
    ).toBe(heading);
    expect(mockGetDatasetById).toHaveBeenCalledTimes(1);
    expect(mockReadGlobalPermissions).toHaveBeenCalledTimes(1);
  });

  it.each(["user", "dataset"])(
    "reloads with the newest token's call when the %s changes",
    async (change) => {
      mockGetDatasetById.mockResolvedValue(datasetPayload(["browsedataset"]));
      const { rerender } = render(<DatasetDetailsPage />);
      await screen.findByRole("heading", { name: "Sea surface temperature" });
      refreshToken();
      rerender(<DatasetDetailsPage />);
      const newestGetDatasetById = vi.fn().mockResolvedValue({
        ...datasetPayload(["browsedataset"]),
        name: "Reloaded dataset",
      });
      const newestReadGlobal = vi.fn().mockResolvedValue({
        evidence: { kind: "read", names: [], coverage: { kind: "exhaustive" } },
      });
      mockTokenCalls = {
        getDatasetById: newestGetDatasetById,
        readGlobalPermissions: newestReadGlobal,
      };
      if (change === "user") mockPrincipalId = "account-b";
      else mockDatasetId = "ds-2";
      rerender(<DatasetDetailsPage />);

      await screen.findByRole("heading", { name: "Reloaded dataset" });
      expect(newestGetDatasetById).toHaveBeenCalledTimes(1);
      expect(newestGetDatasetById.mock.calls[0][0]).toBe(
        change === "dataset" ? "ds-2" : "ds-1",
      );
      expect(newestReadGlobal).toHaveBeenCalledTimes(1);
      expect(mockGetDatasetById).toHaveBeenCalledTimes(1);
    },
  );

  it("reloads with the newest token's call on Try again", async () => {
    mockGetDatasetById.mockRejectedValueOnce(
      Object.assign(new Error("offline"), { status: 500 }),
    );
    const { rerender } = render(<DatasetDetailsPage />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    const newestGetDatasetById = vi
      .fn()
      .mockResolvedValue(datasetPayload(["browsedataset"]));
    mockTokenCalls = {
      ...mockTokenCalls,
      getDatasetById: newestGetDatasetById,
    };
    rerender(<DatasetDetailsPage />);
    // A new token alone does not retry a failed read.
    expect(newestGetDatasetById).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Try again" })).toBe(retry);

    await userEvent.click(retry);

    await screen.findByRole("heading", { name: "Sea surface temperature" });
    expect(newestGetDatasetById).toHaveBeenCalledTimes(1);
    expect(mockGetDatasetById).toHaveBeenCalledTimes(1);
  });

  it("finishes a pending read when the token changes during it", async () => {
    const pending = deferred<unknown>();
    mockGetDatasetById.mockReturnValueOnce(pending.promise);
    const { rerender } = render(<DatasetDetailsPage />);
    await waitFor(() => expect(mockGetDatasetById).toHaveBeenCalledTimes(1));
    const signal = mockReadGlobalPermissions.mock.calls[0][0] as AbortSignal;

    refreshToken();
    rerender(<DatasetDetailsPage />);
    await act(async () => pending.resolve(datasetPayload(["browsedataset"])));

    expect(
      screen.getByRole("heading", { name: "Sea surface temperature" }),
    ).toBeInTheDocument();
    expect(signal.aborted).toBe(false);
    expect(mockGetDatasetById).toHaveBeenCalledTimes(1);
    expect(mockReadGlobalPermissions).toHaveBeenCalledTimes(1);
  });

  it("reads the dataset for the captured principal, and cancels that read when the user changes", async () => {
    const pending = deferred<unknown>();
    mockGetDatasetById.mockReturnValueOnce(pending.promise);
    const { rerender } = render(<DatasetDetailsPage />);
    await waitFor(() => expect(mockGetDatasetById).toHaveBeenCalledTimes(1));
    const read = mockGetDatasetById.mock.calls[0][2] as {
      signal: AbortSignal;
      principalId: string;
    };
    expect(read.principalId).toBe("account-a");
    expect(read.signal.aborted).toBe(false);

    mockGetDatasetById.mockResolvedValue(datasetPayload(["browsedataset"]));
    mockPrincipalId = "account-b";
    rerender(<DatasetDetailsPage />);

    expect(read.signal.aborted).toBe(true);
    await waitFor(() => expect(mockGetDatasetById).toHaveBeenCalledTimes(2));
    expect(mockGetDatasetById.mock.calls[1][2]).toMatchObject({
      principalId: "account-b",
    });
  });

  it("abandons a pending read when the page unmounts", async () => {
    const pending = deferred<unknown>();
    mockGetDatasetById.mockReturnValueOnce(pending.promise);
    const consoleError = vi.spyOn(console, "error");
    const { unmount } = render(<DatasetDetailsPage />);
    await waitFor(() => expect(mockGetDatasetById).toHaveBeenCalledTimes(1));
    const signal = mockReadGlobalPermissions.mock.calls[0][0] as AbortSignal;

    unmount();
    await act(async () => pending.resolve(datasetPayload(["browsedataset"])));

    expect(signal.aborted).toBe(true);
    expect(consoleError).not.toHaveBeenCalled();
    expect(mockLogError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
