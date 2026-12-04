import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  editableDataset,
  mockGetSession,
  mockUseSession,
  mountEditRoute,
  OTHER_PRINCIPAL,
  PRINCIPAL,
  route,
  stubFetch,
} from "./page-test-support";

describe("/datasets/add metadata editor", () => {
  it("starts one metadata workflow on the direct edit route without posting files", async () => {
    const dataset = editableDataset();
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
      datePublished: dataset.datePublished,
      country: dataset.country,
      url: dataset.url,
      citeAs: dataset.citeAs,
    });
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

  it("does not start a workflow when a fresh read already has the requested values", async () => {
    const dataset = editableDataset();
    const update = vi.fn(() => Response.json({ id: OTHER_PRINCIPAL }));
    stubFetch(dataset, update);
    mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    fireEvent.change(title, { target: { value: "Same edit in another tab" } });
    dataset.name = "Same edit in another tab";
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("The metadata already has these values"),
    ).toBeVisible();
    expect(update).not.toHaveBeenCalled();
  });

  it("uses the current required metadata when saving an unrelated edit", async () => {
    const dataset = editableDataset();
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
    stubFetch(dataset, update);
    mountEditRoute();

    const citation = await screen.findByDisplayValue(dataset.citeAs);
    dataset.description = "Description from another editor";
    dataset.country = ["Germany"];
    fireEvent.change(citation, { target: { value: "Updated citation" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("Metadata update progress"),
    ).toBeInTheDocument();
    expect(update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        description: "Description from another editor",
        citeAs: "Updated citation",
      }),
    );
    expect(update.mock.calls[0][0]).toHaveProperty("country", ["Germany"]);
  });

  it("keeps the draft when the same field changed elsewhere", async () => {
    const dataset = editableDataset();
    const update = vi.fn(() => Response.json({ id: PRINCIPAL }));
    stubFetch(dataset, update);
    mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    dataset.name = "Title saved in another tab";
    fireEvent.change(title, { target: { value: "Title still in my draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("The dataset changed while you were editing"),
    ).toBeInTheDocument();
    expect(title).toHaveValue("Title still in my draft");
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

  it("keeps the country draft and does not assume how the workflow clears it", async () => {
    const update = vi.fn(() => Response.json({ id: OTHER_PRINCIPAL }));
    stubFetch(editableDataset(), update);
    mountEditRoute();

    fireEvent.click(
      await screen.findByRole("button", { name: "Remove Poland" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("Country can’t be cleared yet"),
    ).toBeVisible();
    expect(update).not.toHaveBeenCalled();
  });

  it("can edit a dataset whose country projection is a single null value", async () => {
    const dataset = { ...editableDataset(), country: [null] };
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
    stubFetch(dataset, update);
    mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    expect(screen.getByRole("textbox", { name: "Country" })).toHaveValue("");
    fireEvent.change(title, { target: { value: "Title without a country" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("Metadata update progress"),
    ).toBeInTheDocument();
    expect(update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: "Title without a country" }),
    );
    expect(update.mock.calls[0][0]).not.toHaveProperty("country");
  });

  it("preserves attempted optional clears in the draft without submitting them", async () => {
    const dataset = { ...editableDataset(), language: ["en"] };
    const update = vi.fn(() => Response.json({ id: OTHER_PRINCIPAL }));
    stubFetch(dataset, update);
    mountEditRoute();

    const sourceLink = await screen.findByDisplayValue(dataset.url);
    const citation = screen.getByDisplayValue(dataset.citeAs);
    fireEvent.change(sourceLink, { target: { value: "" } });
    fireEvent.change(citation, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove en" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("Source link can’t be cleared yet"),
    ).toBeVisible();
    expect(screen.getByText("Citation can’t be cleared yet")).toBeVisible();
    expect(screen.getByText("Language can’t be cleared yet")).toBeVisible();
    expect(sourceLink).toHaveValue("");
    expect(citation).toHaveValue("");
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects a malformed country list that mixes strings and nulls", async () => {
    stubFetch({ ...editableDataset(), country: ["Poland", null] });
    mountEditRoute();

    expect(
      await screen.findByText("We couldn't load this dataset"),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("preserves a legacy headline when changing another field", async () => {
    const headline = "H".repeat(151);
    const dataset = { ...editableDataset(), headline };
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: OTHER_PRINCIPAL });
    });
    stubFetch(dataset, update);
    mountEditRoute();

    fireEvent.change(await screen.findByRole("textbox", { name: /Title/ }), {
      target: { value: "A new title" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("Metadata update progress"),
    ).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ headline }));
  });

  it.each([
    [409, "This dataset can't be updated right now"],
    [404, "The metadata update is unavailable"],
  ] as const)(
    "keeps the draft on workflow start HTTP %i",
    async (status, notice) => {
      const update = vi.fn(() => new Response(null, { status }));
      stubFetch(editableDataset(), update);
      mountEditRoute();

      const title = await screen.findByRole("textbox", { name: /Title/ });
      fireEvent.change(title, { target: { value: "Still in the form" } });
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

      expect(await screen.findByText(notice)).toBeVisible();
      expect(title).toHaveValue("Still in the form");
      expect(update).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("Metadata update progress")).toBeNull();
    },
  );

  it("keeps a denied draft and sends no automatic retry", async () => {
    const update = vi.fn(() => new Response(null, { status: 401 }));
    stubFetch(editableDataset(), update);
    mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    fireEvent.change(title, { target: { value: "Unsaved edit" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("You can't save changes to this dataset"),
    ).toBeInTheDocument();
    expect(title).toHaveValue("Unsaved edit");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(update).toHaveBeenCalledTimes(1);
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it("reports a revoked edit grant as a denial when the update returns 401 with code 101", async () => {
    const dataset = editableDataset();
    const update = vi.fn(() => {
      dataset.permissions = [];
      return Response.json({ code: 101 }, { status: 401 });
    });
    stubFetch(dataset, update);
    mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    fireEvent.change(title, { target: { value: "Title still in the draft" } });
    const save = screen.getByRole("button", { name: "Save changes" });
    fireEvent.click(save);

    expect(
      await screen.findByText("You can't save changes to this dataset"),
    ).toBeVisible();
    expect(screen.queryByText(/once your session refreshes/)).toBeNull();
    expect(title).toHaveValue("Title still in the draft");
    expect(save).toBeDisabled();
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("preserves the draft when the metadata read before the write returns 401", async () => {
    const dataset = editableDataset();
    let readStatus = 200;
    mockGetSession.mockResolvedValue({
      accessToken: "token-1",
      user: { id: PRINCIPAL },
    });
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
    stubFetch(
      () =>
        readStatus === 401
          ? new Response(null, { status: 401 })
          : Response.json(dataset),
      update,
    );
    const { rerender } = mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    fireEvent.change(title, { target: { value: "Title still in the draft" } });
    const save = screen.getByRole("button", { name: "Save changes" });
    readStatus = 401;
    fireEvent.click(save);
    await screen.findByText("You can't save changes to this dataset");
    expect(title).toHaveValue("Title still in the draft");
    expect(save).toBeDisabled();
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();

    readStatus = 200;
    mockUseSession.mockReturnValue({
      status: "authenticated",
      data: { accessToken: "token-2", user: { id: PRINCIPAL } },
    });
    rerender(route());
    await waitFor(() => expect(save).toBeEnabled());
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(save);
    expect(
      await screen.findByText("Metadata update progress"),
    ).toBeInTheDocument();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("preserves the draft when the global permissions read before the write returns 401", async () => {
    const dataset = { ...editableDataset(), permissions: [] };
    const globalPermissions = vi.fn<() => string[] | Response>(() => [
      "EditDataset",
    ]);
    mockGetSession.mockResolvedValue({
      accessToken: "token-1",
      user: { id: PRINCIPAL },
    });
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
    stubFetch(dataset, update, { globalPermissions });
    const { rerender } = mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    fireEvent.change(title, { target: { value: "Title still in the draft" } });
    const save = screen.getByRole("button", { name: "Save changes" });
    globalPermissions.mockReturnValueOnce(new Response(null, { status: 401 }));
    fireEvent.click(save);
    await screen.findByText("You can't save changes to this dataset");
    expect(title).toHaveValue("Title still in the draft");
    expect(save).toBeDisabled();
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();

    mockUseSession.mockReturnValue({
      status: "authenticated",
      data: { accessToken: "token-2", user: { id: PRINCIPAL } },
    });
    rerender(route());
    await waitFor(() => expect(save).toBeEnabled());
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(save);
    expect(
      await screen.findByText("Metadata update progress"),
    ).toBeInTheDocument();
    expect(update).toHaveBeenCalledTimes(1);
  });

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

  it("allows a manual save after a same-account refresh recovers from 401", async () => {
    const dataset = editableDataset();
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
    update.mockReturnValueOnce(new Response(null, { status: 401 }));
    stubFetch(dataset, update);
    const { rerender } = mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    fireEvent.change(title, {
      target: { value: "Title before session refresh" },
    });
    const save = screen.getByRole("button", { name: "Save changes" });
    fireEvent.click(save);
    await screen.findByText("You can't save changes to this dataset");
    expect(save).toBeDisabled();

    mockUseSession.mockReturnValue({
      status: "authenticated",
      data: { accessToken: "token-2", user: { id: PRINCIPAL } },
    });
    rerender(route());

    await waitFor(() => expect(save).toBeEnabled());
    expect(title).toHaveValue("Title before session refresh");
    expect(update).toHaveBeenCalledTimes(1);
    fireEvent.click(save);
    expect(
      await screen.findByText("Metadata update progress"),
    ).toBeInTheDocument();
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("allows a guarded manual retry when refreshing the session cannot read the dataset", async () => {
    const dataset = editableDataset();
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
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

    readDataset.mockReturnValueOnce(new Response(null, { status: 503 }));
    mockUseSession.mockReturnValue({
      status: "authenticated",
      data: { accessToken: "token-2", user: { id: PRINCIPAL } },
    });
    rerender(route());
    await waitFor(() => expect(save).toBeEnabled());
    expect(title).toHaveValue("Title before session refresh");
    expect(update).toHaveBeenCalledTimes(1);

    fireEvent.click(save);
    expect(await screen.findByText("Metadata update progress")).toBeVisible();
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("keeps a draft locked when the refreshed account has lost edit access", async () => {
    const dataset = editableDataset();
    const update = vi.fn(() => new Response(null, { status: 401 }));
    const readDataset = vi.fn(() => Response.json(dataset));
    stubFetch(readDataset, update);
    const { rerender } = mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    fireEvent.change(title, {
      target: { value: "Title before session refresh" },
    });
    const save = screen.getByRole("button", { name: "Save changes" });
    fireEvent.click(save);
    await screen.findByText("You can't save changes to this dataset");

    dataset.permissions = [];
    mockUseSession.mockReturnValue({
      status: "authenticated",
      data: { accessToken: "token-2", user: { id: PRINCIPAL } },
    });
    await act(async () => rerender(route()));

    expect(readDataset).toHaveBeenCalledTimes(3);
    expect(save).toBeDisabled();
    expect(title).toHaveValue("Title before session refresh");
    expect(update).toHaveBeenCalledTimes(1);
  });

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
      screen.getByLabelText("Earth and related environmental sciences"),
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
      expect(mockGetSession).not.toHaveBeenCalled();
    },
  );

  it("keeps the draft and the saved license after a late vocabulary 401", async () => {
    const dataset = editableDataset();
    const update = vi.fn((body: Record<string, unknown>) => {
      Object.assign(dataset, body);
      return Response.json({ id: PRINCIPAL });
    });
    let respondWithLicenses!: (response: Response) => void;
    const licenseResponse = new Promise<Response>((resolve) => {
      respondWithLicenses = resolve;
    });
    mockGetSession.mockResolvedValue({
      accessToken: "token-1",
      user: { id: PRINCIPAL },
    });
    stubFetch(dataset, update, { licenses: () => licenseResponse });
    mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    fireEvent.change(title, { target: { value: "Title while licenses load" } });
    await act(async () =>
      respondWithLicenses(new Response(null, { status: 401 })),
    );

    expect(mockGetSession).not.toHaveBeenCalled();
    expect(title).toHaveValue("Title while licenses load");
    fireEvent.click(screen.getByRole("button", { name: dataset.license }));
    expect(screen.queryByRole("button", { name: /MIT License/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Metadata update progress")).toBeVisible();
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Title while licenses load",
        license: "cc-by-4.0",
      }),
    );
  });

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

  it("prevents duplicate submits and discards the pending draft after an account change", async () => {
    let finishUpdate!: (response: Response) => void;
    const update = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finishUpdate = resolve;
        }),
    );
    const dataset = editableDataset();
    stubFetch(dataset, update);
    const { rerender, container } = mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    fireEvent.change(title, { target: { value: "First account draft" } });
    const form = container.querySelector("form");
    if (!form) throw new Error("Expected the metadata form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));

    dataset.permissions = [];
    mockUseSession.mockReturnValue({
      status: "authenticated",
      data: { accessToken: "token-2", user: { id: OTHER_PRINCIPAL } },
    });
    rerender(route());
    expect(
      await screen.findByText("You can't edit this dataset"),
    ).toBeInTheDocument();
    await act(async () => finishUpdate(Response.json({ id: PRINCIPAL })));

    expect(screen.queryByDisplayValue("First account draft")).toBeNull();
    expect(screen.queryByText("Metadata update progress")).toBeNull();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("abandons a pending preflight before dispatching a write after an account change", async () => {
    const dataset = editableDataset();
    let finishPreflight!: (response: Response) => void;
    const readDataset = vi.fn(() => Promise.resolve(Response.json(dataset)));
    readDataset.mockImplementationOnce(() =>
      Promise.resolve(Response.json(dataset)),
    );
    readDataset.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finishPreflight = resolve;
        }),
    );
    const update = vi.fn(() => Response.json({ id: PRINCIPAL }));
    stubFetch(readDataset, update);
    const { rerender } = mountEditRoute();

    const title = await screen.findByRole("textbox", { name: /Title/ });
    fireEvent.change(title, { target: { value: "First account draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(readDataset).toHaveBeenCalledTimes(2));

    dataset.permissions = [];
    mockUseSession.mockReturnValue({
      status: "authenticated",
      data: { accessToken: "token-2", user: { id: OTHER_PRINCIPAL } },
    });
    rerender(route());
    await screen.findByText("You can't edit this dataset");
    await act(async () =>
      finishPreflight(
        Response.json({ ...dataset, permissions: ["editdataset"] }),
      ),
    );

    expect(screen.queryByDisplayValue("First account draft")).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });
});
