import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  editableDataset,
  mockGetSession,
  mockReplace,
  mockUseSession,
  mountEditRoute,
  mountRoute,
  OTHER_PRINCIPAL,
  PRINCIPAL,
  route,
  setFlags,
  stubFetch,
} from "./page-test-support";

describe("/datasets/add routing", () => {
  it("refuses to edit a dataset without confirmed permission on a direct link", async () => {
    const urls = stubFetch({
      id: PRINCIPAL,
      name: "Private record",
      permissions: [],
    });
    mountEditRoute();

    expect(
      await screen.findByText("You can't edit this dataset"),
    ).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Private record")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(urls.some((url) => url.includes("/storage/upload"))).toBe(false);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("does not load a malformed edit URL or fall through to creation", async () => {
    const urls = stubFetch();
    mountEditRoute("");

    expect(await screen.findByText("Dataset not found")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Start processing" }),
    ).toBeNull();
    expect(urls.some((url) => url.includes("/dataset/"))).toBe(false);
  });

  it("shows a permission denial when the direct link's metadata read returns 403", async () => {
    const urls = stubFetch(() => new Response(null, { status: 403 }));
    mountEditRoute();

    expect(
      await screen.findByText("You can't edit this dataset"),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(urls.some((url) => url.includes("/dataset/update"))).toBe(false);
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it("does not load edit data without a signed-in principal", async () => {
    const urls = stubFetch();
    mockUseSession.mockReturnValue({ status: "unauthenticated", data: null });
    mountEditRoute();

    expect(
      await screen.findByText("Sign in to edit dataset metadata"),
    ).toBeInTheDocument();
    expect(urls.some((url) => url.includes("/dataset/"))).toBe(false);
  });

  it("rejects a mismatched dataset response even if it carries edit permission", async () => {
    stubFetch({ ...editableDataset(), id: OTHER_PRINCIPAL });
    mountEditRoute();

    expect(
      await screen.findByText("We couldn't load this dataset"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("rechecks a direct edit link after an initial 401 and same-account refresh", async () => {
    const readDataset = vi.fn(() => Response.json(editableDataset()));
    readDataset.mockReturnValueOnce(new Response(null, { status: 401 }));
    stubFetch(readDataset);
    const { rerender } = mountEditRoute();

    expect(
      await screen.findByText("Waiting for your session to refresh"),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(mockGetSession).not.toHaveBeenCalled();

    mockUseSession.mockReturnValue({
      status: "authenticated",
      data: { accessToken: "token-2", user: { id: PRINCIPAL } },
    });
    rerender(route());
    expect(await screen.findByRole("textbox", { name: /Title/ })).toHaveValue(
      "Ocean readings",
    );
    expect(readDataset).toHaveBeenCalledTimes(2);
  });

  it("composes the shared onboarding owner around the form without starting anything", async () => {
    const urls = stubFetch();
    setFlags({ datasetOnboarding: true, datasetOnboardingMonitoring: true });

    mountRoute();

    expect(screen.getByTestId("dashboard-layout")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Add new dataset" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Start processing" }),
      ).toBeEnabled();
    });

    // Reaching the route reads the uploader's allowed extensions and the
    // vocabularies the form needs — and starts no workflow process.
    expect(urls.filter((url) => url.includes("/workflow-process"))).toEqual([]);
    expect(urls.filter((url) => url.includes("/dataset/onboard"))).toEqual([]);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("still redirects away when the onboarding availability flag is off", async () => {
    stubFetch();
    setFlags({ datasetOnboarding: false, datasetOnboardingMonitoring: true });

    mountRoute();

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalled();
    });
    expect(
      screen.queryByRole("heading", { name: "Add new dataset" }),
    ).toBeNull();
  });

  it("keeps the page reachable when only the rollout flag is off", async () => {
    stubFetch();
    setFlags({ datasetOnboarding: true, datasetOnboardingMonitoring: false });

    mountRoute();

    // The page renders; it is the submission that is disabled, so an existing
    // process stays explainable and the form states stay reachable.
    await waitFor(() => {
      expect(
        screen.getByText("Adding datasets is currently unavailable"),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: "Start processing" }),
    ).toBeDisabled();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
