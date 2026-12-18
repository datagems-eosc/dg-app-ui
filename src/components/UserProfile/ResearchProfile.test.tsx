import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { createProfileApi } from "@/lib/userProfile";
import { ResearchProfile } from "./ResearchProfile";

const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name }), {
    target: { value },
  });
const notify = vi.fn();
beforeEach(() => {
  notify.mockClear();
});
const profile = { affiliation: "Gdańsk" };
const request = () =>
  vi.fn(async (_url: string, _init: RequestInit) => Response.json(profile));
it.each([403, 404, 503])(
  "keeps unavailable details read-only and lets the user retry (%s)",
  async (status) => {
    const send = request().mockResolvedValueOnce(
      new Response(null, { status }),
    );
    render(<ResearchProfile notify={notify} api={createProfileApi(send)} />);
    expect(screen.getByText("Loading profile…")).toBeVisible();
    await screen.findByText(
      status === 403
        ? "You don’t have access to this profile."
        : "Couldn’t load your profile.",
    );
    expect(screen.queryByLabelText("Affiliation")).toBeNull();
    fireEvent.click(
      within(screen.getByRole("region", { name: "Profile" })).getByRole(
        "button",
        { name: "Try again" },
      ),
    );
    expect(await screen.findByDisplayValue("Gdańsk")).toBeVisible();
  },
);
it("validates the location pair, retains failed edits and cancels back to the last saved details", async () => {
  const writes: unknown[] = [];
  const send = vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === "POST") {
      const data = JSON.parse(String(init.body));
      writes.push(data);
      return writes.length === 1
        ? new Response(null, { status: 503 })
        : Response.json(data);
    }
    return Response.json(
      url.includes("keywords") ? { status: "pending" } : profile,
    );
  });
  render(<ResearchProfile notify={notify} api={createProfileApi(send)} />);
  await screen.findByDisplayValue("Gdańsk");
  change("City", "Paris");
  click("Save");
  expect(screen.getByText("Enter both city and country.")).toBeVisible();
  expect(writes).toHaveLength(0);
  change("Country", "France");
  click("Save");
  await screen.findByText("Couldn’t save your profile.");
  expect(screen.getByDisplayValue("Paris")).toBeVisible();
  click("Save");
  await waitFor(() => expect(notify).toHaveBeenCalledWith("Profile saved"));
  expect(writes[1]).toEqual({
    ...profile,
    dateOfBirth: null,
    location: { city: "Paris", country: "France" },
  });
  change("Affiliation", "Oxford");
  click("Cancel");
  expect(screen.getByDisplayValue("Gdańsk")).toBeVisible();
  expect(screen.getByDisplayValue("Paris")).toBeVisible();
});
const id = "0000-0002-1825-0097";
const summary = { id, name: "Josiah Carberry" };
it.each([
  { ...profile, location: { city: "Paris", country: "France" } },
  { affiliation: "Updated elsewhere" },
])("blocks a stale draft when another tab saved %o", async (latest) => {
  const writes = vi.fn();
  let current = profile;
  const api = createProfileApi(async (url, init) => {
    if (init.method === "POST") writes();
    return Response.json(
      url.includes("keywords") ? { status: "pending" } : current,
    );
  });
  render(<ResearchProfile notify={notify} api={api} />);
  await screen.findByDisplayValue("Gdańsk");
  change("Affiliation", "Oxford");
  current = latest;
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Your profile changed",
  );
  expect(writes).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue("Oxford")).toBeVisible();
});
it("keeps the draft and asks to reload when the save response loses the existing date", async () => {
  const api = createProfileApi(async (url, init) => {
    if (url.includes("keywords")) return Response.json({ status: "pending" });
    if (init.method === "POST") return Response.json({ affiliation: "Oxford" });
    return Response.json({ ...profile, dateOfBirth: "1990-05-01T00:00:00Z" });
  });
  render(<ResearchProfile notify={notify} api={api} />);
  await screen.findByDisplayValue("Gdańsk");
  change("Affiliation", "Oxford");
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Reload and check your details.",
  );
  expect(screen.getByDisplayValue("Oxford")).toBeVisible();
  expect(notify).not.toHaveBeenCalled();
});
it("preserves the current date of birth without editing it or writing the linked ORCID", async () => {
  const dateOfBirth = "1991-04-15T00:00:00+02:00";
  const writes: unknown[] = [];
  let current = {
    ...profile,
    orcid: { id },
    dateOfBirth: null as string | null,
  };
  const api = createProfileApi(async (url, init) => {
    if (url.includes("keywords")) return Response.json({ status: "pending" });
    if (init.method !== "GET") {
      const body = JSON.parse(String(init.body));
      writes.push(body);
      current = { ...current, ...body, dateOfBirth: body.dateOfBirth ?? null };
    }
    const fields = new URL(url, "https://example.org").searchParams.getAll("f");
    return Response.json({
      ...current,
      dateOfBirth: fields.includes("dateOfBirth")
        ? current.dateOfBirth
        : undefined,
    });
  });
  render(<ResearchProfile notify={notify} api={api} />);
  await screen.findByDisplayValue("Gdańsk");
  current.dateOfBirth = dateOfBirth;
  change("Affiliation", "Oxford");
  click("Save");
  await waitFor(() => expect(notify).toHaveBeenCalledWith("Profile saved"));
  expect(writes).toEqual([
    { affiliation: "Oxford", location: null, dateOfBirth },
  ]);
  expect(screen.getByRole("button", { name: "Unlink" })).toBeVisible();
  expect(document.body).not.toHaveTextContent(dateOfBirth);
});
it("preserves safe ORCID error details when the Gateway also reports a known code", async () => {
  const api = createProfileApi(async (url) =>
    url.includes("summary")
      ? Response.json(
          {
            visibility: "system",
            message: "Internal failure",
            causes: [
              {
                code: "ORCID_NOT_FOUND",
                visibility: "user",
                message: "Public record unavailable.",
                correlationId: "ref-record",
              },
            ],
          },
          { status: 424 },
        )
      : Response.json(
          url.includes("keywords") ? { status: "pending" } : profile,
        ),
  );
  render(<ResearchProfile notify={notify} api={api} />);
  await screen.findByDisplayValue("Gdańsk");
  change("iD or link", id);
  click("Continue");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Public record unavailable.",
  );
  click("Show error details");
  expect(screen.getByRole("dialog")).toHaveTextContent("ref-record");
  expect(document.body).not.toHaveTextContent("Internal failure");
});
it("checks the checksum locally and discards a late preview after editing a link", async () => {
  let resolve!: (r: Response) => void;
  const delayed = new Promise<Response>((done) => {
    resolve = done;
  });
  const send = vi.fn(async (url: string) =>
    url.includes("summary")
      ? delayed
      : Response.json(
          url.includes("keywords") ? { status: "pending" } : profile,
        ),
  );
  render(<ResearchProfile notify={notify} api={createProfileApi(send)} />);
  await screen.findByDisplayValue("Gdańsk");
  change("iD or link", `${id.slice(0, -1)}8`);
  click("Continue");
  expect(screen.getByText("Enter a valid ORCID iD or link.")).toBeVisible();
  change("iD or link", `https://orcid.org/${id}`);
  click("Continue");
  expect(
    send.mock.calls.filter(([url]) => url.includes("summary")),
  ).toHaveLength(1);
  change("iD or link", "other");
  resolve(Response.json(summary));
  await waitFor(() => expect(screen.getByDisplayValue("other")).toBeVisible());
  expect(screen.queryByText(summary.name)).toBeNull();
});
it("links and unlinks only on confirmation, preserving the independent draft through retries", async () => {
  const writes: string[] = [];
  const send = vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === "GET")
      return Response.json(
        url.includes("summary")
          ? summary
          : url.includes("keywords")
            ? { status: "pending" }
            : writes.length === 2
              ? { ...profile, orcid: { id } }
              : profile,
      );
    writes.push(String(init.method));
    if (writes.length === 1) return new Response(null, { status: 503 });
    return init.method === "DELETE"
      ? new Response(null)
      : Response.json({ ...profile, orcid: { id } });
  });
  render(<ResearchProfile notify={notify} api={createProfileApi(send)} />);
  await screen.findByDisplayValue("Gdańsk");
  change("Affiliation", "Oxford");
  const section = within(screen.getByRole("region", { name: "ORCID" }));
  const action = (name: string) =>
    fireEvent.click(section.getByRole("button", { name }));
  change("iD or link", id);
  click("Continue");
  await section.findByRole("button", { name: "Cancel" });
  expect(section.getByText("Is this your record?")).toBeVisible();
  action("Cancel");
  expect(screen.getByDisplayValue(id)).toHaveFocus();
  expect(writes).toEqual([]);
  click("Continue");
  await section.findByRole("button", { name: "Save" });
  action("Save");
  await section.findByRole("alert");
  action("Save");
  await section.findByRole("button", { name: "Unlink" });
  expect(notify).toHaveBeenCalledWith("ORCID record linked");
  action("Unlink");
  action("Cancel");
  expect(writes).toEqual(["POST", "POST"]);
  action("Unlink");
  action("Unlink");
  await section.findByRole("textbox");
  expect(notify).toHaveBeenCalledWith("ORCID record unlinked");
  expect(writes).toEqual(["POST", "POST", "DELETE"]);
  expect(screen.getByDisplayValue("Oxford")).toBeVisible();
});
it.each([
  { sources: [undefined] },
  { sources: ["other"] },
  { sources: ["orcid", "other"] },
  { sources: ["session", undefined] },
])(
  "avoids guessing where interests came from for $sources",
  async ({ sources }) => {
    const api = createProfileApi(async (url) =>
      Response.json(
        url.includes("keywords")
          ? {
              status: "ok",
              keywords: sources.map((source, i) => ({
                value: `Topic ${i}`,
                source,
              })),
            }
          : profile,
      ),
    );
    render(<ResearchProfile notify={notify} api={api} />);
    await screen.findByText("Topic 0");
    expect(
      screen.getByText("DataGEMS inferred these interests."),
    ).toBeVisible();
  },
);
it.each([200, 503])(
  "keeps the previous interests during a failed refresh (%i) and recovers on retry",
  async (status) => {
    let reads = 0;
    let finish!: (response: Response) => void;
    const retry = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const api = createProfileApi(async (url) => {
      if (url.includes("keywords")) {
        reads++;
        if (reads === 1)
          return Response.json({
            status: "ok",
            keywords: [{ value: "Rain", source: "session" }],
          });
        if (reads === 2) return Response.json({ status: "error" }, { status });
        return retry;
      }
      if (url.includes("summary")) return Response.json(summary);
      return Response.json(
        url.includes("orcid/persist") ? { ...profile, orcid: { id } } : profile,
      );
    });
    render(<ResearchProfile notify={notify} api={api} />);
    await screen.findByText("Rain");
    change("iD or link", id);
    click("Continue");
    const section = within(screen.getByRole("region", { name: "ORCID" }));
    fireEvent.click(await section.findByRole("button", { name: "Save" }));
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByText("Rain")).toBeVisible();
    click("Try again");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByText("Rain")).toBeVisible();
    finish(
      Response.json({
        status: "ok",
        keywords: [{ value: "Wind", source: "orcid" }],
      }),
    );
    await screen.findByText("Wind");
    expect(screen.queryByText("Rain")).toBeNull();
  },
);
it("refreshes pending interests on demand without losing edits", async () => {
  let pending = true;
  const api = createProfileApi(async (url) =>
    Response.json(
      url.includes("keywords")
        ? pending
          ? { status: "pending" }
          : { status: "ok", keywords: [{ value: "Rain", source: "session" }] }
        : profile,
    ),
  );
  render(<ResearchProfile notify={notify} api={api} />);
  await screen.findByDisplayValue("Gdańsk");
  change("Affiliation", "Oxford");
  pending = false;
  click("Refresh interests");
  expect(await screen.findByText("Rain")).toBeVisible();
  expect(screen.getByDisplayValue("Oxford")).toBeVisible();
});
it("ranks interests and refreshes their source after linking without losing edits", async () => {
  let linked = false;
  let resolveRefresh!: () => void;
  const refresh = new Promise<void>((resolve) => {
    resolveRefresh = resolve;
  });
  const started = vi.fn();
  const api = createProfileApi(async (url) => {
    if (url.includes("summary")) return Response.json(summary);
    if (url.includes("orcid/persist")) linked = true;
    if (linked && url.includes("keywords")) {
      started();
      await refresh;
    }
    if (url.includes("keywords"))
      return Response.json({
        status: "ok",
        keywords: Array.from({ length: 6 }, (_, i) => ({
          weight: i / 10,
          value: `Topic ${i}`,
          source: linked ? "orcid" : "session",
        })),
      });
    return Response.json(linked ? { ...profile, orcid: { id } } : profile);
  });
  render(<ResearchProfile notify={notify} api={api} />);
  await screen.findByText("Topic 5");
  const interests = within(screen.getByRole("list", { name: "Interests" }));
  const visibleTopics = () =>
    interests.getAllByRole("listitem").map((item) => item.textContent);
  expect(visibleTopics()).toEqual([
    "Topic 5",
    "Topic 4",
    "Topic 3",
    "Topic 2",
    "Topic 1",
    "+1 more",
  ]);
  click("+1 more interests");
  expect(visibleTopics().slice(-2)).toEqual(["Topic 0", "Show less"]);
  click("Show less, interests");
  expect(visibleTopics()).not.toContain("Topic 0");
  change("Affiliation", "Oxford");
  change("iD or link", id);
  click("Continue");
  const section = within(screen.getByRole("region", { name: "ORCID" }));
  fireEvent.click(await section.findByRole("button", { name: "Save" }));
  await waitFor(() => expect(started).toHaveBeenCalledOnce());
  expect(screen.getByText("Topic 5")).toBeVisible();
  expect(screen.queryByText("Loading interests…")).toBeNull();
  resolveRefresh();
  await screen.findByText(/Inferred from .*ORCID/);
  expect(screen.getByDisplayValue("Oxford")).toBeVisible();
});
it.each([
  ["pending", "Your interests are being updated."],
  ["no_profile", "Your profile isn’t ready yet."],
  ["no_queries", "Your interests will appear after you search."],
  ["no_keywords", "No interests identified yet."],
  ["error", "Interests are unavailable."],
  ["unexpected", "Interests are unavailable."],
])("keeps details usable when interests report %s", async (status, message) => {
  const api = createProfileApi(async (url) =>
    Response.json(url.includes("keywords") ? { status } : profile),
  );
  render(<ResearchProfile notify={notify} api={api} />);
  await screen.findByDisplayValue("Gdańsk");
  expect(
    screen.getByRole("region", { name: "Your interests" }),
  ).toHaveTextContent(message);
});

it("shows the safe Gateway reason and reference without losing the draft", async () => {
  const send = async (url: string, init: RequestInit) =>
    init.method === "POST"
      ? Response.json(
          {
            message: "Internal service detail",
            visibility: "system",
            causes: [
              {
                statusCode: 400,
                message: "Affiliation is too long.",
                visibility: "user",
                correlationId: "ref-profile",
              },
            ],
          },
          { status: 424 },
        )
      : Response.json(
          url.includes("keywords") ? { status: "pending" } : profile,
        );
  render(<ResearchProfile notify={notify} api={createProfileApi(send)} />);
  await screen.findByDisplayValue("Gdańsk");
  change("Affiliation", "Oxford");
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Affiliation is too long.",
  );
  click("Show error details");
  expect(screen.getByRole("dialog")).toHaveTextContent("ref-profile");
  expect(document.body).not.toHaveTextContent("Internal service detail");
  expect(screen.getByDisplayValue("Oxford")).toBeInTheDocument();
  expect(notify).not.toHaveBeenCalled();
});

it.each([
  ["Profile", "me?", "Profile could not be loaded."],
  ["Your interests", "keywords?", "Keywords are unavailable."],
  ["ORCID", "summary?", "This record is private."],
])(
  "uses the Gateway message for %s and hides technical details",
  async (name, path, message) => {
    const api = createProfileApi(async (url) =>
      url.includes(path)
        ? Response.json(
            {
              message,
              visibility: "user",
              causes: [{ message: "hidden", visibility: "system" }],
            },
            { status: 424 },
          )
        : Response.json(
            url.includes("keywords") ? { status: "pending" } : profile,
          ),
    );
    render(<ResearchProfile api={api} notify={notify} />);
    if (name === "ORCID") {
      await screen.findByDisplayValue("Gdańsk");
      change("iD or link", id);
      click("Continue");
    }
    const section = within(screen.getByRole("region", { name }));
    expect(await section.findByRole("alert")).toHaveTextContent(message);
    expect(document.body).not.toHaveTextContent("hidden");
  },
);

it("does not announce a previous account's save after switching users", async () => {
  let finish!: (response: Response) => void;
  const saving = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const first = createProfileApi(async (url, init) =>
    init.method === "POST"
      ? saving
      : Response.json(
          url.includes("keywords") ? { status: "pending" } : profile,
        ),
  );
  const second = createProfileApi(async (url) =>
    Response.json(
      url.includes("keywords")
        ? { status: "pending" }
        : { affiliation: "Paris" },
    ),
  );
  const { rerender } = render(
    <ResearchProfile key="first" api={first} notify={notify} />,
  );
  await screen.findByDisplayValue("Gdańsk");
  change("Affiliation", "Oxford");
  click("Save");
  await screen.findByText("Saving…");
  rerender(<ResearchProfile key="second" api={second} notify={notify} />);
  finish(Response.json({ affiliation: "Oxford" }));
  await screen.findByDisplayValue("Paris");
  expect(notify).not.toHaveBeenCalled();
});
