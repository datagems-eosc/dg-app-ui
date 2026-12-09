import { render } from "@testing-library/react";
import { afterEach, beforeEach, expect, vi } from "vitest";

const mockUseSession = vi.fn();
const mockGetSession = vi.fn();
const mockReplace = vi.fn();
const mockPush = vi.fn();
const mockSearchParams = vi.fn(() => new URLSearchParams());

vi.mock("next-auth/react", () => ({
  useSession: () => mockUseSession(),
  getSession: () => mockGetSession(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useSearchParams: () => mockSearchParams(),
}));

// The application shell. It is unrelated to onboarding and makes its own
// requests; the real shell around this page is covered by the browser evidence.
vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="dashboard-layout">{children}</div>
  ),
}));

vi.mock("@/contexts/CollectionsContext", () => ({
  useCollections: () => ({
    apiCollections: [],
    isLoadingApiCollections: false,
    extraCollections: [],
    refreshExtraCollections: vi.fn(),
    notifyCollectionModified: vi.fn(),
  }),
}));

import { FeatureFlagsProvider } from "@/contexts/FeatureFlagsContext";
import { FEATURE_FLAGS_STORAGE_KEY } from "@/lib/featureFlags/storage";
import { clearVocabularyCache } from "@/lib/vocabularyService";
import DatasetsLayout from "../layout";
import AddDatasetPage from "./page";

const API_BASE = "https://gateway.test/dg";
const PRINCIPAL = "0d6f2a3c-1b44-4e9a-8f07-52c1a7d9e380";

const OTHER_PRINCIPAL = "f19c5b02-77ae-4d31-9c5e-2a840be6f1cc";
const editableDataset = () => ({
  id: PRINCIPAL,
  name: "Ocean readings",
  headline: "Sea temperatures",
  description: "Historical readings",
  license: "cc-by-4.0",
  keywords: ["ocean"],
  fieldOfScience: ["EARTH AND RELATED ENVIRONMENTAL SCIENCES"],
  datePublished: "2022-09-20",
  country: ["Poland"],
  permissions: ["editdataset"],
  url: "https://ocean.example/",
  citeAs: "Ocean Institute",
});

const stubFetch = (
  dataset?: Record<string, unknown> | (() => Response | Promise<Response>),
  onUpdate?: (body: Record<string, unknown>) => Response | Promise<Response>,
  options: {
    fieldsOfScience?: () => Response;
    globalPermissions?: () => string[] | Response;
    workflow?: (path: string) => Response;
    licenses?: { code: string; name: string }[] | (() => Promise<Response>);
  } = {},
) => {
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      urls.push(url);
      if (new URL(url).pathname.endsWith(`/dataset/${PRINCIPAL}`) && dataset) {
        return typeof dataset === "function"
          ? dataset()
          : Response.json(dataset);
      }
      if (new URL(url).pathname.endsWith("/principal/me")) {
        const permissions = options.globalPermissions?.() ?? [];
        return permissions instanceof Response
          ? permissions
          : Response.json({ permissions });
      }
      if (
        new URL(url).pathname.endsWith("/workflow-process/update-metadata") &&
        onUpdate
      ) {
        expect(init?.method).toBe("POST");
        return onUpdate(JSON.parse(String(init?.body)));
      }
      if (
        options.workflow &&
        new URL(url).pathname.includes("/workflow-process/")
      ) {
        return options.workflow(new URL(url).pathname);
      }
      if (url.includes("/storage/upload/allowed-extension")) {
        return new Response(JSON.stringify([".csv"]), { status: 200 });
      }
      if (
        url.endsWith("/vocabulary/fields-of-science") &&
        options.fieldsOfScience
      ) {
        return options.fieldsOfScience();
      }
      if (url.endsWith("/vocabulary/license") && options.licenses) {
        return typeof options.licenses === "function"
          ? options.licenses()
          : Response.json(options.licenses);
      }
      if (url.includes("/vocabulary/")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), {
        status: 500,
      });
    }),
  );
  return urls;
};

const setFlags = (overrides: Record<string, boolean>) => {
  window.localStorage.setItem(
    FEATURE_FLAGS_STORAGE_KEY,
    JSON.stringify(overrides),
  );
};

/** The real route composition: `app/datasets/layout.tsx` around the page. */
const route = () => (
  <FeatureFlagsProvider>
    <DatasetsLayout>
      <AddDatasetPage />
    </DatasetsLayout>
  </FeatureFlagsProvider>
);
const mountRoute = () => render(route());

function mountEditRoute(id = PRINCIPAL, enableMetadataEdit = true) {
  mockSearchParams.mockReturnValue(new URLSearchParams({ datasetId: id }));
  setFlags({
    datasetOnboarding: false,
    ...(enableMetadataEdit ? { datasetMetadataEdit: true } : {}),
  });
  return mountRoute();
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetSession.mockReset();
  clearVocabularyCache();
  mockSearchParams.mockReturnValue(new URLSearchParams());
  window.__env = { ...window.__env, DATAGEMS_API_BASE_URL: API_BASE };
  window.localStorage.clear();
  window.sessionStorage.clear();
  mockUseSession.mockReturnValue({
    status: "authenticated",
    data: { accessToken: "token-1", user: { id: PRINCIPAL } },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

export {
  API_BASE,
  OTHER_PRINCIPAL,
  PRINCIPAL,
  editableDataset,
  mockGetSession,
  mockReplace,
  mockUseSession,
  mountEditRoute,
  mountRoute,
  route,
  setFlags,
  stubFetch,
};
