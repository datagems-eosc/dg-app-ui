import { expect, it, vi } from "vitest";
import { createProfileApi } from "./userProfile";

it("keeps an absent date empty and excludes account and ORCID fields from profile writes", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ affiliation: "A" }))
    .mockResolvedValueOnce(Response.json({ affiliation: "A" }))
    .mockResolvedValueOnce(Response.json({ affiliation: "B" }));
  const api = createProfileApi(request);
  expect(await api.read()).toEqual({ affiliation: "A" });
  const draft = { affiliation: "B", email: "private", orcid: { id: "old" } };
  expect(await api.save(draft, { affiliation: "A" })).toEqual({
    affiliation: "B",
  });
  expect(request.mock.calls[0][0]).toContain(
    "/user/profile/me?f=affiliation&f=location.city&f=location.country&f=orcid.id",
  );
  const [path, init] = request.mock.calls[2];
  expect(path).toContain("/user/profile/me/persist?");
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body)).toEqual({
    affiliation: "B",
    dateOfBirth: null,
  });
});
it.each([
  Response.json({}),
  Response.json({ affiliation: "A", location: {} }),
  Response.json({ affiliation: "A", dateOfBirth: {} }),
  Response.json({ affiliation: "A", dateOfBirth: "" }),
  Response.json({ affiliation: "A", dateOfBirth: "invalid" }),
  new Response(null, { status: 503 }),
])(
  "does not write if the current profile cannot be read safely (%#)",
  async (response) => {
    const request = vi.fn().mockResolvedValueOnce(response);
    const api = createProfileApi(request);
    await expect(
      api.save({ affiliation: "B", location: null }, { affiliation: "A" }),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][1].method).toBe("GET");
  },
);
it("does not confirm a save if the Gateway drops the existing date of birth", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ affiliation: "A", dateOfBirth: "1990-05-01T00:00:00Z" }),
    )
    .mockResolvedValueOnce(Response.json({ affiliation: "B" }));
  await expect(
    createProfileApi(request).save(
      { affiliation: "B", location: null },
      { affiliation: "A" },
    ),
  ).rejects.toThrow("Couldn’t confirm");
});
it.each(["link", "unlink"] as const)(
  "blocks %s if another tab linked a different record",
  async (action) => {
    const request = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ affiliation: "A", orcid: { id: "0000-0001-5109-3700" } }),
    );
    const api = createProfileApi(request);
    await expect(api[action]("0000-0002-1825-0097")).rejects.toThrow(
      "ORCID link changed",
    );
    expect(request.mock.calls.map(([, init]) => init.method)).toEqual(["GET"]);
  },
);
it("uses separate preview, link, interest and bodyless unlink calls", async () => {
  const id = "0000-0002-1825-0097";
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id, name: "Josiah" }))
    .mockResolvedValueOnce(Response.json({ affiliation: "A" }))
    .mockResolvedValueOnce(Response.json({ affiliation: "A", orcid: { id } }))
    .mockResolvedValueOnce(Response.json({ status: "pending" }))
    .mockResolvedValueOnce(Response.json({ affiliation: "A", orcid: { id } }))
    .mockResolvedValueOnce(new Response(null));
  const api = createProfileApi(request);
  expect(await api.preview(id)).toEqual({ id, name: "Josiah" });
  await api.link(id);
  expect(await api.interests()).toMatchObject({ status: "pending" });
  await api.unlink(id);
  expect(
    request.mock.calls.map(([url, init]) => [
      url.split("?")[0],
      init.method,
      init.body,
    ]),
  ).toEqual([
    [`/user/profile/orcid/${id}/summary`, "GET", undefined],
    ["/user/profile/me", "GET", undefined],
    ["/user/profile/me/orcid/persist", "POST", JSON.stringify({ id })],
    ["/user/profile/me/keywords", "GET", undefined],
    ["/user/profile/me", "GET", undefined],
    ["/user/profile/me/orcid", "DELETE", undefined],
  ]);
});
it.each([
  ["ORCID_INVALID_ID", "valid"],
  ["ORCID_NOT_FOUND", "No record"],
])("translates %s without echoing personal data", async (code, message) => {
  const api = createProfileApi(async () =>
    Response.json(
      { causes: [{ code, message: "private data" }] },
      { status: 424 },
    ),
  );
  await expect(api.preview("0000-0002-1825-0097")).rejects.toThrow(message);
});

it.each([
  { status: "ok", keywords: [null] },
  { status: "ok", keywords: [{ value: {} }] },
  { status: "ok", keywords: "bad data" },
])("treats malformed interest data as unavailable", async (body) => {
  const api = createProfileApi(async () => Response.json(body));
  expect(await api.interests()).toEqual({ status: "error" });
});

it("recognizes the original ORCID failure behind an intermediate service", async () => {
  const api = createProfileApi(async () =>
    Response.json(
      {
        message: "Platform service failed.",
        visibility: "user",
        causes: [
          { code: 104, visibility: "system" },
          { code: "ORCID_NOT_FOUND", visibility: "system", message: "private" },
        ],
      },
      { status: 424 },
    ),
  );
  await expect(api.preview("0000-0002-1825-0097")).rejects.toThrow(
    "No record found for this ORCID iD.",
  );
});

it.each([
  { affiliation: "A", location: { city: {}, country: "PL" } },
  { affiliation: "A", orcid: {} },
  { affiliation: "A", orcid: { id: "0000-0002-1825-0097", name: {} } },
])(
  "rejects malformed personal details before they reach the form",
  async (body) => {
    const api = createProfileApi(async () => Response.json(body));
    await expect(api.read()).rejects.toThrow("Profile unavailable.");
  },
);
