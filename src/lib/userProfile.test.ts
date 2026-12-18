import { expect, it, vi } from "vitest";
import { createProfileApi } from "./userProfile";

it("limits writes to editable fields and reads back the Gateway profile", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ affiliation: "A" }))
    .mockResolvedValueOnce(Response.json({ affiliation: "B" }));
  const api = createProfileApi(request);
  expect(await api.read()).toEqual({ affiliation: "A" });
  const draft = { affiliation: "B", email: "private", orcid: { id: "old" } };
  expect(await api.save(draft)).toEqual({ affiliation: "B" });
  expect(request.mock.calls[0][0]).toContain(
    "/user/profile/me?f=affiliation&f=location.city&f=location.country&f=orcid.id",
  );
  const [path, init] = request.mock.calls[1];
  expect(path).toContain("/user/profile/me/persist?");
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body)).toEqual({ affiliation: "B" });
});
it("uses separate preview, link, interest and bodyless unlink calls", async () => {
  const id = "0000-0002-1825-0097";
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id, name: "Josiah" }))
    .mockResolvedValueOnce(Response.json({ affiliation: "A", orcid: { id } }))
    .mockResolvedValueOnce(Response.json({ status: "pending" }))
    .mockResolvedValueOnce(new Response(null));
  const api = createProfileApi(request);
  expect(await api.preview(id)).toEqual({ id, name: "Josiah" });
  await api.link(id);
  expect(await api.interests()).toMatchObject({ status: "pending" });
  await api.unlink();
  expect(
    request.mock.calls.map(([url, init]) => [
      url.split("?")[0],
      init.method,
      init.body,
    ]),
  ).toEqual([
    [`/user/profile/orcid/${id}/summary`, "GET", undefined],
    ["/user/profile/me/orcid/persist", "POST", JSON.stringify({ id })],
    ["/user/profile/me/keywords", "GET", undefined],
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
