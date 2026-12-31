import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  API_BASE,
  editableDataset,
  mockGetSession,
  mockReplace,
  mockUseSession,
  mountEditRoute,
  OTHER_PRINCIPAL,
  PRINCIPAL,
  route,
  stubFetch,
} from "./page-test-support";

describe("/datasets/add metadata editor", () => {
  it("finds another update after 409 and returns to the unsaved draft", async () => {
    const update = vi.fn(() => new Response(null, { status: 409 }));
    const run = {
      id: OTHER_PRINCIPAL,
      processId: "40bafc09-ffdd-4b21-a11d-adc2f886fcf7",
      status: 2,
      dataset: { id: PRINCIPAL },
    };
    stubFetch(editableDataset(), update, {
      workflow: (path) =>
        Response.json(
          path.endsWith("/query")
            ? { items: update.mock.calls.length ? [{ ...run, status: 0 }] : [] }
            : path.endsWith("/config")
              ? { items: [] }
              : run,
        ),
    });
    mountEditRoute();
    fireEvent.change(await screen.findByRole("textbox", { name: /Title/ }), {
      target: { value: "Unsaved title" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Metadata update progress")).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Done" }));
    expect(await screen.findByRole("textbox", { name: /Title/ })).toHaveValue(
      "Unsaved title",
    );
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
    expect(update).toHaveBeenCalledOnce();
  });
  it("keeps metadata editing off by default even when the editor has a Gateway grant", async () => {
    const urls = stubFetch(editableDataset());
    mountEditRoute(PRINCIPAL, false);

    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(screen.queryByRole("textbox", { name: /Title/ })).toBeNull();
    expect(
      urls.some((url) =>
        new URL(url).pathname.endsWith(`/dataset/${PRINCIPAL}`),
      ),
    ).toBe(false);
  });

  it("checks current edit access before showing a stored workflow on the direct route", async () => {
    window.localStorage.setItem(
      `metadata-update:${JSON.stringify([API_BASE, PRINCIPAL, PRINCIPAL])}`,
      OTHER_PRINCIPAL,
    );
    const urls = stubFetch({ ...editableDataset(), permissions: [] });
    mountEditRoute();

    expect(
      await screen.findByText("You can't edit this dataset"),
    ).toBeVisible();
    expect(screen.queryByText("Metadata update progress")).toBeNull();
    expect(
      urls.some((url) => new URL(url).pathname.includes("/workflow-process/")),
    ).toBe(false);
  });

  it("tracks an active metadata update started in another browser before offering edits", async () => {
    const run = {
      id: OTHER_PRINCIPAL,
      processId: "40bafc09-ffdd-4b21-a11d-adc2f886fcf7",
      status: 0,
      dataset: { id: PRINCIPAL },
    };
    const urls = stubFetch(editableDataset(), undefined, {
      workflow: (path) =>
        Response.json(
          path.endsWith("/query")
            ? { items: [{ ...run, id: PRINCIPAL, processId: PRINCIPAL }, run] }
            : path.endsWith("/config")
              ? { items: [] }
              : run,
        ),
    });
    mountEditRoute();
    await waitFor(() =>
      expect(
        urls.some((url) =>
          new URL(url).pathname.endsWith(
            `/workflow-process/${OTHER_PRINCIPAL}`,
          ),
        ),
      ).toBe(true),
    );
    expect(
      screen.getByRole("heading", { name: "Metadata update progress" }),
    ).toBeVisible();
    expect(screen.queryByRole("textbox", { name: /Title/ })).toBeNull();
  });

  it("starts the workflow for a dataset without a publication date using only contract fields", async () => {
    const dataset = {
      ...editableDataset(),
      datePublished: null,
      doi: "10.0000/example",
      language: ["en"],
    };
    const update = vi.fn((_body: Record<string, unknown>) =>
      Response.json({ id: OTHER_PRINCIPAL, processId: PRINCIPAL }),
    );
    const urls = stubFetch(dataset, update);
    const { container } = mountEditRoute();

    fireEvent.change(await screen.findByRole("textbox", { name: /Title/ }), {
      target: { value: "Updated ocean readings" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByRole("heading", { name: "Metadata update progress" }),
    ).toBeVisible();
    expect(update).toHaveBeenCalledExactlyOnceWith({
      id: PRINCIPAL,
      name: "Updated ocean readings",
      headline: dataset.headline,
      description: dataset.description,
      license: dataset.license,
      keywords: dataset.keywords,
      fieldOfScience: dataset.fieldOfScience,
      country: dataset.country,
      language: dataset.language,
      citeAs: dataset.citeAs,
      url: dataset.url,
    });
    expect(
      urls.some((url) => {
        const { pathname, searchParams } = new URL(url);
        return (
          pathname.endsWith("/workflow-process/update-metadata") &&
          searchParams.get("f") === "Id"
        );
      }),
    ).toBe(true);
    await waitFor(() =>
      expect(
        urls.some((url) =>
          new URL(url).pathname.endsWith(
            `/workflow-process/${OTHER_PRINCIPAL}`,
          ),
        ),
      ).toBe(true),
    );
    expect(container.querySelector('input[type="file"]')).toBeNull();
    expect(
      urls.some((url) =>
        /\/dataset\/update|\/storage\/upload|\/workflow-process\/onboard/.test(
          url,
        ),
      ),
    ).toBe(false);
  });

  it("reloads the persisted metadata before editing after a failed workflow", async () => {
    const dataset = editableDataset();
    const startUpdate = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: OTHER_PRINCIPAL });
    });
    stubFetch(dataset, startUpdate, {
      workflow: (path) =>
        path.endsWith("/config")
          ? Response.json({ items: [] })
          : Response.json({
              id: OTHER_PRINCIPAL,
              status: 1,
              processId: "40bafc09-ffdd-4b21-a11d-adc2f886fcf7",
              dataset: { id: PRINCIPAL },
            }),
    });
    mountEditRoute();

    fireEvent.change(await screen.findByRole("textbox", { name: /Title/ }), {
      target: { value: "Persisted title before the workflow failed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Edit metadata" }),
    );

    const title = await screen.findByRole("textbox", { name: /Title/ });
    expect(title).toHaveValue("Persisted title before the workflow failed");
    expect(screen.getByRole("button", { name: "Retry update" })).toBeEnabled();
    fireEvent.change(title, {
      target: { value: "Revised title after failure" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(startUpdate).toHaveBeenCalledTimes(2));
    expect(startUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: "Revised title after failure" }),
    );
  });

  it.each([false, true])(
    "resubmits only reviewed stored values after reload (concurrent edit: %s)",
    async (concurrent) => {
      window.localStorage.setItem(
        `metadata-update:${JSON.stringify([API_BASE, PRINCIPAL, PRINCIPAL])}`,
        OTHER_PRINCIPAL,
      );
      const dataset = editableDataset();
      const startUpdate = vi.fn(() => Response.json({ id: OTHER_PRINCIPAL }));
      stubFetch(dataset, startUpdate, {
        workflow: (path) =>
          path.endsWith("/config")
            ? Response.json({ items: [] })
            : Response.json({
                id: OTHER_PRINCIPAL,
                status: 1,
                processId: "40bafc09-ffdd-4b21-a11d-adc2f886fcf7",
                dataset: { id: PRINCIPAL },
              }),
      });
      mountEditRoute();
      fireEvent.click(
        await screen.findByRole("button", { name: "Edit metadata" }),
      );
      expect(await screen.findByRole("textbox", { name: /Title/ })).toHaveValue(
        dataset.name,
      );
      expect(screen.getByText("Review the saved metadata")).toBeVisible();
      if (concurrent) dataset.name = "Title from the fresh read";
      fireEvent.click(
        screen.getByRole("button", { name: "Resubmit saved values" }),
      );
      if (concurrent) {
        expect(
          await screen.findByText("The dataset changed while you were editing"),
        ).toBeVisible();
        expect(startUpdate).not.toHaveBeenCalled();
        return;
      }

      await waitFor(() =>
        expect(startUpdate).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            id: PRINCIPAL,
            name: dataset.name,
            url: dataset.url,
            citeAs: dataset.citeAs,
            language: [],
          }),
        ),
      );
      await act(async () => {});
      expect(startUpdate).toHaveBeenCalledOnce();
    },
  );

  it("shows all five completed steps after a license-only change", async () => {
    const steps = [
      { id: "dmm", kind: 6, order: 0, taskId: "DatasetDmmMetadataUpdate" },
      { id: "cdd", kind: 7, order: 1, taskId: "DatasetCddMetadataUpdate" },
      {
        id: "package",
        kind: 8,
        order: 2,
        taskId: "DatasetPackagingMetadataUpdate",
      },
      {
        id: "recommend",
        kind: 9,
        order: 3,
        taskId: "DatasetRecommenderMetadataUpdate",
      },
      {
        id: "link",
        kind: 10,
        order: 4,
        taskId: "DatasetLinkingMetadataUpdate",
      },
    ];
    const dataset = editableDataset();
    const startUpdate = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: OTHER_PRINCIPAL });
    });
    stubFetch(dataset, startUpdate, {
      licenses: [
        { code: "cc-by-4.0", name: "CC BY 4.0" },
        { code: "cc0-1.0", name: "CC0 1.0" },
      ],
      workflow: (path) =>
        path.endsWith("/config")
          ? Response.json({
              items: [
                { id: "40bafc09-ffdd-4b21-a11d-adc2f886fcf7", kind: 6, steps },
              ],
            })
          : Response.json({
              id: OTHER_PRINCIPAL,
              processId: "40bafc09-ffdd-4b21-a11d-adc2f886fcf7",
              status: 2,
              dataset: { id: PRINCIPAL },
              steps: steps.map(({ id }) => ({
                id: `run-${id}`,
                stepId: id,
                status: 2,
              })),
            }),
    });
    mountEditRoute();

    fireEvent.click(await screen.findByRole("button", { name: "CC BY 4.0" }));
    fireEvent.click(screen.getByRole("button", { name: "CC0 1.0" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Save dataset metadata")).toBeVisible();
    expect(screen.getByText("Refresh the search index")).toBeVisible();
    expect(screen.getByText("Update dataset packaging")).toBeVisible();
    expect(screen.getByText("Update recommendations")).toBeVisible();
    expect(screen.getByText("Update dataset linking")).toBeVisible();
    expect(screen.getAllByText("Completed", { exact: true })).toHaveLength(5);
  });

  it.each([
    { scenario: "retries the same metadata after a partial failure" },
    {
      scenario: "retries with a colleague's new headline",
      newHeadline: "A colleague's headline",
    },
    {
      scenario: "blocks retry after a colleague's edit while the form is open",
      concurrentTitle: "A colleague's title",
    },
  ])("$scenario", async ({ newHeadline, concurrentTitle }) => {
    const dataset = editableDataset();
    const startUpdate = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: OTHER_PRINCIPAL });
    });
    stubFetch(dataset, startUpdate, {
      workflow: (path) =>
        path.endsWith("/config")
          ? Response.json({ items: [] })
          : Response.json({
              id: OTHER_PRINCIPAL,
              status: 1,
              processId: "40bafc09-ffdd-4b21-a11d-adc2f886fcf7",
              dataset: { id: PRINCIPAL },
            }),
    });
    mountEditRoute();
    const submittedTitle = "Title saved before indexing failed";
    fireEvent.change(await screen.findByRole("textbox", { name: /Title/ }), {
      target: { value: submittedTitle },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const edit = await screen.findByRole("button", { name: "Edit metadata" });
    const expectedHeadline = newHeadline ?? dataset.headline;
    dataset.headline = expectedHeadline;
    fireEvent.click(edit);

    const retry = await screen.findByRole("button", {
      name: newHeadline ? "Resubmit saved values" : "Retry update",
    });
    if (concurrentTitle) dataset.name = concurrentTitle;
    fireEvent.click(retry);
    if (concurrentTitle) {
      expect(
        await screen.findByText("The dataset changed while you were editing"),
      ).toBeVisible();
      expect(startUpdate).toHaveBeenCalledOnce();
    } else {
      await waitFor(() => expect(startUpdate).toHaveBeenCalledTimes(2));
      expect(startUpdate.mock.calls[1][0]).toEqual({
        ...startUpdate.mock.calls[0][0],
        headline: expectedHeadline,
      });
    }
  });

  it.each([undefined, "A colleague's title"])(
    "restores the failed draft when the current title is %s",
    async (concurrentTitle) => {
      const dataset = editableDataset();
      const startUpdate = vi.fn(() => Response.json({ id: OTHER_PRINCIPAL }));
      stubFetch(dataset, startUpdate, {
        workflow: (path) =>
          path.endsWith("/config")
            ? Response.json({ items: [] })
            : Response.json({
                id: OTHER_PRINCIPAL,
                status: 1,
                processId: "40bafc09-ffdd-4b21-a11d-adc2f886fcf7",
                dataset: { id: PRINCIPAL },
              }),
      });
      mountEditRoute();

      fireEvent.change(await screen.findByRole("textbox", { name: /Title/ }), {
        target: { value: "Title that failed to save" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      const edit = await screen.findByRole("button", { name: "Edit metadata" });
      if (concurrentTitle) dataset.name = concurrentTitle;
      fireEvent.click(edit);

      const title = await screen.findByRole("textbox", { name: /Title/ });
      expect(title).toHaveValue("Title that failed to save");
      expect(startUpdate).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      if (concurrentTitle) {
        expect(
          await screen.findByText("The dataset changed while you were editing"),
        ).toBeVisible();
        expect(title).toHaveValue("Title that failed to save");
        expect(startUpdate).toHaveBeenCalledOnce();
        return;
      }
      await waitFor(() => expect(startUpdate).toHaveBeenCalledTimes(2));
      expect(startUpdate.mock.calls[1]).toEqual(startUpdate.mock.calls[0]);
    },
  );

  it("keeps the draft and blocks duplicate submission when Gateway returns no process ID", async () => {
    const update = vi.fn(() =>
      Response.json({ items: [{ id: PRINCIPAL }], count: 1 }),
    );
    const urls = stubFetch(editableDataset(), update);
    mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    fireEvent.change(title, { target: { value: "Still in the form" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("We couldn't confirm that the update started"),
    ).toBeInTheDocument();
    expect(title).toHaveValue("Still in the form");
    expect(update).toHaveBeenCalledTimes(1);
    expect(
      urls.filter((url) =>
        new URL(url).pathname.endsWith(`/dataset/${PRINCIPAL}`),
      ),
    ).toHaveLength(2);
    expect(screen.queryByText("Metadata update progress")).toBeNull();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("keeps a conflicting draft without starting a workflow", async () => {
    const dataset = editableDataset();
    const update = vi.fn(() => Response.json({ id: PRINCIPAL }));
    stubFetch(dataset, update);
    mountEditRoute();
    const title = await screen.findByRole("textbox", { name: /Title/ });

    dataset.name = "A colleague's title";
    fireEvent.change(title, { target: { value: "Edited title" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("The dataset changed while you were editing"),
    ).toBeVisible();
    expect(title).toHaveValue("Edited title");
    expect(update).not.toHaveBeenCalled();
  });

  it("keeps the draft without writing if the current record cannot be verified", async () => {
    let dataset = editableDataset();
    const update = vi.fn(() => Response.json({ id: PRINCIPAL }));
    stubFetch(() => Response.json(dataset), update);
    mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    dataset = { ...dataset, id: OTHER_PRINCIPAL };
    fireEvent.change(title, { target: { value: "Title still in my draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("We couldn't verify the current metadata"),
    ).toBeVisible();
    expect(title).toHaveValue("Title still in my draft");
    expect(update).not.toHaveBeenCalled();
  });

  it("requires a country on legacy datasets and keeps other edits while it is added", async () => {
    const dataset = { ...editableDataset(), country: [null] };
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
    stubFetch(dataset, update);
    mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    const country = screen.getByRole("textbox", { name: "Country" });
    expect(country).toHaveValue("");
    fireEvent.change(title, { target: { value: "Title without a country" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Enter one country")).toBeVisible();
    expect(update).not.toHaveBeenCalled();
    expect(title).toHaveValue("Title without a country");

    fireEvent.change(country, { target: { value: "PL" } });
    fireEvent.keyDown(country, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText("Metadata update progress"),
    ).toBeInTheDocument();
    expect(update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        name: "Title without a country",
        country: ["PL"],
      }),
    );
  });

  it.each([
    [409, "This dataset can't be updated right now"],
    [404, "The metadata update is unavailable"],
  ] as const)(
    "keeps the draft on workflow start HTTP %i",
    async (status, notice) => {
      const update = vi.fn(() =>
        status === 409
          ? Response.json(
              { code: 116, message: "Another workflow is in progress" },
              { status },
            )
          : new Response(null, { status }),
      );
      stubFetch(editableDataset(), update);
      mountEditRoute();

      const title = await screen.findByRole("textbox", { name: /Title/ });
      fireEvent.change(title, { target: { value: "Still in the form" } });
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

      expect(await screen.findByText(notice)).toBeVisible();
      expect(title).toHaveValue("Still in the form");
      if (status === 409) {
        expect(
          screen.getByRole("button", { name: "Save changes" }),
        ).toBeDisabled();
      }
      expect(update).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("Metadata update progress")).toBeNull();
    },
  );

  it.each([undefined, 101])(
    "keeps the draft after write HTTP 401 (code: %s)",
    async (code) => {
      const dataset = editableDataset();
      const update = vi.fn(() => {
        if (code === undefined) return new Response(null, { status: 401 });
        dataset.permissions = [];
        return Response.json({ code }, { status: 401 });
      });
      stubFetch(dataset, update);
      mountEditRoute();

      const title = await screen.findByRole("textbox", { name: /Title/ });
      fireEvent.change(title, { target: { value: "Unsaved edit" } });
      const save = screen.getByRole("button", { name: "Save changes" });
      fireEvent.click(save);

      expect(
        await screen.findByText("You can't save changes to this dataset"),
      ).toBeVisible();
      const refreshNotice = screen.queryByText(/once your session refreshes/);
      if (code === 101) expect(refreshNotice).toBeNull();
      else expect(refreshNotice).toBeVisible();
      expect(title).toHaveValue("Unsaved edit");
      expect(save).toBeDisabled();
      expect(update).toHaveBeenCalledOnce();
      expect(mockGetSession).toHaveBeenCalledTimes(code === 101 ? 0 : 1);
    },
  );

  it.each(["dataset", "global permissions"])(
    "keeps the draft when the %s preflight returns 401",
    async (failedRead) => {
      const dataset = editableDataset();
      if (failedRead === "global permissions") dataset.permissions = [];
      let preflightUnauthorized = false;
      const update = vi.fn(() => Response.json({ id: OTHER_PRINCIPAL }));
      const unauthorized = () => new Response(null, { status: 401 });
      stubFetch(
        () =>
          preflightUnauthorized && failedRead === "dataset"
            ? unauthorized()
            : Response.json(dataset),
        update,
        {
          globalPermissions: () =>
            preflightUnauthorized && failedRead === "global permissions"
              ? unauthorized()
              : ["EditDataset"],
        },
      );
      const { rerender } = mountEditRoute();

      const title = await screen.findByRole("textbox", { name: /Title/ });
      fireEvent.change(title, {
        target: { value: "Title still in the draft" },
      });
      const save = screen.getByRole("button", { name: "Save changes" });
      preflightUnauthorized = true;
      fireEvent.click(save);
      await screen.findByText("You can't save changes to this dataset");
      expect(title).toHaveValue("Title still in the draft");
      expect(save).toBeDisabled();
      expect(mockGetSession).toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();

      preflightUnauthorized = false;
      mockUseSession.mockReturnValue({
        status: "authenticated",
        data: { accessToken: "token-2", user: { id: PRINCIPAL } },
      });
      rerender(route());
      await waitFor(() => expect(save).toBeEnabled());
      expect(update).not.toHaveBeenCalled();
      fireEvent.click(save);
      expect(await screen.findByText("Metadata update progress")).toBeVisible();
      expect(update).toHaveBeenCalledOnce();
    },
  );

  it("can retry a save after a transient failure to read the only edit grant", async () => {
    const dataset = { ...editableDataset(), permissions: [] };
    const globalPermissions = vi.fn<() => string[] | Response>(() => [
      "EditDataset",
    ]);
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
    stubFetch(dataset, update, { globalPermissions });
    mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    const save = screen.getByRole("button", { name: "Save changes" });
    fireEvent.change(title, { target: { value: "Title still in the draft" } });
    globalPermissions.mockReturnValueOnce(new Response(null, { status: 503 }));
    fireEvent.click(save);

    expect(
      await screen.findByText("We couldn't check your edit access"),
    ).toBeVisible();
    expect(title).toHaveValue("Title still in the draft");
    expect(update).not.toHaveBeenCalled();
    expect(save).toBeEnabled();

    fireEvent.click(save);
    expect(
      await screen.findByText("Metadata update progress"),
    ).toBeInTheDocument();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it.each([401, 503])(
    "uses a confirmed dataset grant when global permissions return %i",
    async (status) => {
      const dataset = editableDataset();
      const update = vi.fn((body: Record<string, unknown>) => {
        Object.assign(dataset, body);
        return Response.json({ id: PRINCIPAL });
      });
      stubFetch(dataset, update, {
        globalPermissions: () => new Response(null, { status }),
      });
      mountEditRoute();

      const title = await screen.findByRole("textbox", { name: /Title/ });
      fireEvent.change(title, { target: { value: "Authorized dataset edit" } });
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

      expect(await screen.findByText("Metadata update progress")).toBeVisible();
      expect(update).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["allowed", "unavailable", "denied"])(
    "rechecks edit access after token refresh (%s)",
    async (access) => {
      const dataset = editableDataset();
      const update = vi.fn(() => Response.json({ id: OTHER_PRINCIPAL }));
      update.mockReturnValueOnce(new Response(null, { status: 401 }));
      const readDataset = vi.fn(() => Response.json(dataset));
      stubFetch(readDataset, update);
      const { rerender } = mountEditRoute();
      const title = await screen.findByRole("textbox", { name: /Title/ });
      fireEvent.change(title, {
        target: { value: "Title before session refresh" },
      });
      const save = screen.getByRole("button", { name: "Save changes" });
      fireEvent.click(save);
      await screen.findByText(/once your session refreshes/);
      expect(save).toBeDisabled();

      if (access === "denied") dataset.permissions = [];
      if (access === "unavailable")
        readDataset.mockReturnValueOnce(new Response(null, { status: 503 }));
      mockUseSession.mockReturnValue({
        status: "authenticated",
        data: { accessToken: "token-2", user: { id: PRINCIPAL } },
      });
      await act(async () => rerender(route()));
      expect(title).toHaveValue("Title before session refresh");
      expect(update).toHaveBeenCalledOnce();
      if (access === "denied") {
        await waitFor(() =>
          expect(screen.queryByText(/once your session refreshes/)).toBeNull(),
        );
        expect(save).toBeDisabled();
        expect(readDataset).toHaveBeenCalledTimes(3);
      } else {
        await waitFor(() => expect(save).toBeEnabled());
        expect(readDataset).toHaveBeenCalledTimes(3);
        if (access === "unavailable") {
          expect(
            screen.getByText("We couldn't check your edit access"),
          ).toBeVisible();
        }
        fireEvent.click(save);
        expect(
          await screen.findByText("Metadata update progress"),
        ).toBeVisible();
        expect(update).toHaveBeenCalledTimes(2);
      }
    },
  );

  it("uses the recovered fields-of-science vocabulary for prefill and save", async () => {
    const dataset = editableDataset();
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
    const fieldsOfScience = vi.fn(() =>
      Response.json({
        hierarchy: [
          {
            code: "1",
            name: "NATURAL SCIENCES",
            children: [
              { code: "1.5", name: dataset.fieldOfScience[0] },
              { code: "1.2", name: "COMPUTER AND INFORMATION SCIENCES" },
            ],
          },
        ],
      }),
    );
    fieldsOfScience.mockReturnValueOnce(new Response(null, { status: 503 }));
    stubFetch(dataset, update, { fieldsOfScience });
    mountEditRoute();

    fireEvent.click(await screen.findByText("Natural sciences"));
    expect(
      await screen.findByLabelText("Earth and related environmental sciences"),
    ).toBeChecked();
    fireEvent.click(screen.getByLabelText("Computer and information sciences"));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("Metadata update progress"),
    ).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        fieldOfScience: [
          "EARTH AND RELATED ENVIRONMENTAL SCIENCES",
          "COMPUTER AND INFORMATION SCIENCES",
        ],
      }),
    );
    expect(fieldsOfScience).toHaveBeenCalledTimes(2);
  });

  it.each([401, 503])(
    "keeps the saved fields of science when the vocabulary returns %s",
    async (status) => {
      const dataset = editableDataset();
      const savedFields = [...dataset.fieldOfScience];
      const update = vi.fn((body: Record<string, unknown>) => {
        Object.assign(dataset, body);
        return Response.json({ id: PRINCIPAL });
      });
      const fieldsOfScience = vi.fn(() => new Response(null, { status }));
      mockGetSession.mockResolvedValue({
        accessToken: "token-1",
        user: { id: PRINCIPAL },
      });
      stubFetch(dataset, update, { fieldsOfScience });
      mountEditRoute();

      expect(
        await screen.findByText(
          "Fields of science are unavailable. Any saved values are kept.",
        ),
      ).toBeInTheDocument();
      fireEvent.change(screen.getByDisplayValue(dataset.name), {
        target: { value: "Title without vocabulary" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

      expect(
        await screen.findByText("Metadata update progress"),
      ).toBeInTheDocument();
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Title without vocabulary" }),
      );
      expect(dataset.fieldOfScience).toEqual(savedFields);
      expect(fieldsOfScience).toHaveBeenCalledTimes(2);
      expect(mockGetSession).toHaveBeenCalledTimes(status === 401 ? 2 : 0);
    },
  );

  it("offers only supported license changes in the metadata editor", async () => {
    const dataset = editableDataset();
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
    stubFetch(dataset, update, {
      licenses: [
        { code: "cc-by-4.0", name: "CC BY 4.0" },
        { code: "cc0-1.0", name: "CC0 1.0" },
      ],
    });
    mountEditRoute();

    fireEvent.click(await screen.findByRole("button", { name: "CC BY 4.0" }));
    expect(screen.queryByText("Add Custom License")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "CC0 1.0" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("Metadata update progress"),
    ).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ license: "cc0-1.0" }),
    );
  });

  it("displays and preserves a stored legacy license", async () => {
    const dataset = { ...editableDataset(), license: "custom" };
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
    stubFetch(dataset, update, {
      licenses: [{ code: "cc-by-4.0", name: "CC BY 4.0" }],
    });
    mountEditRoute();

    expect(await screen.findByRole("button", { name: "custom" })).toBeVisible();
    expect(
      screen.queryByPlaceholderText("Enter custom license name"),
    ).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: /Title/ }), {
      target: { value: "Unrelated change" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("Metadata update progress"),
    ).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ license: "custom" }),
    );
  });

  it("shows field validation without sending an incomplete edit", async () => {
    const update = vi.fn(() => Response.json({ id: PRINCIPAL }));
    stubFetch(editableDataset(), update);
    mountEditRoute();

    fireEvent.change(await screen.findByRole("textbox", { name: /Title/ }), {
      target: { value: "  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Title is required")).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });

  it.each(["preflight", "write"])(
    "drops the old draft if the account changes during %s",
    async (pending) => {
      const dataset = editableDataset();
      let finish!: (response: Response) => void;
      const response = new Promise<Response>((resolve) => {
        finish = resolve;
      });
      const readDataset = vi.fn(() => Promise.resolve(Response.json(dataset)));
      const update = vi.fn(() =>
        Promise.resolve(Response.json({ id: PRINCIPAL })),
      );
      readDataset.mockImplementationOnce(() =>
        Promise.resolve(Response.json(dataset)),
      );
      if (pending === "preflight") readDataset.mockReturnValueOnce(response);
      else update.mockReturnValueOnce(response);
      stubFetch(readDataset, update);
      const { rerender, container } = mountEditRoute();
      const title = await screen.findByRole("textbox", { name: /Title/ });
      fireEvent.change(title, { target: { value: "First account draft" } });
      const form = container.querySelector("form");
      if (!form) throw new Error("Expected the metadata form");
      fireEvent.submit(form);
      fireEvent.submit(form);
      if (pending === "preflight") {
        await waitFor(() => expect(readDataset).toHaveBeenCalledTimes(2));
        expect(update).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(update).toHaveBeenCalledOnce());
      }
      expect(
        screen.getByRole("button", { name: "Back to dataset" }),
      ).toBeDisabled();

      dataset.permissions = [];
      mockUseSession.mockReturnValue({
        status: "authenticated",
        data: { accessToken: "token-2", user: { id: OTHER_PRINCIPAL } },
      });
      rerender(route());
      await screen.findByText("You can't edit this dataset");
      const late =
        pending === "preflight"
          ? { ...dataset, permissions: ["editdataset"] }
          : { id: PRINCIPAL };
      await act(async () => finish(Response.json(late)));

      expect(screen.queryByDisplayValue("First account draft")).toBeNull();
      expect(screen.queryByText("Metadata update progress")).toBeNull();
      expect(update).toHaveBeenCalledTimes(pending === "write" ? 1 : 0);
    },
  );
});
