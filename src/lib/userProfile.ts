import {
  gatewayErrorFromResponse,
  ownCopy,
  reportGatewayError,
} from "./gatewayError";

export type Details = {
  affiliation: string;
  location?: { city: string; country: string } | null;
};
export type Profile = Details & { orcid?: { id: string } };
export type Summary = { id: string; name?: string | null };
export type Interests = {
  status:
    | "ok"
    | "no_profile"
    | "pending"
    | "no_keywords"
    | "no_queries"
    | "error";
  keywords?: { value: string; weight?: number; source?: string }[];
};
type Request = (endpoint: string, init: RequestInit) => Promise<Response>;
export type ProfileApi = ReturnType<typeof createProfileApi>;
export class ProfileError extends Error {}

function hasValidDetails(value: unknown): boolean {
  if (
    !value ||
    typeof value !== "object" ||
    !("affiliation" in value) ||
    typeof value.affiliation !== "string"
  )
    return false;
  if (!("location" in value) || value.location == null) return true;
  const { location } = value;
  return (
    typeof location === "object" &&
    "city" in location &&
    "country" in location &&
    typeof location.city === "string" &&
    typeof location.country === "string"
  );
}

function sameDetails(a: Details, b: Details) {
  return (
    a.affiliation === b.affiliation &&
    a.location?.city === b.location?.city &&
    a.location?.country === b.location?.country
  );
}

export function profileErrorCopy(reason: unknown, fallback: string) {
  return reason instanceof ProfileError
    ? ownCopy(reason.cause, reason.message)
    : ownCopy(reason, fallback);
}

function isSummary(value: unknown): value is Summary {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    (!("name" in value) || value.name == null || typeof value.name === "string")
  );
}

export function createProfileApi(request: Request) {
  async function call(path: string, fields: string[], init: RequestInit = {}) {
    const query = fields.length
      ? `?${fields.map((field) => `f=${field}`).join("&")}`
      : "";
    const response = await request(`/user/profile/${path}${query}`, {
      method: "GET",
      cache: "no-store",
      ...init,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const failure = reportGatewayError(
        "userProfile",
        gatewayErrorFromResponse(response.status, body),
      );
      const code = Array.isArray(body?.causes)
        ? body.causes.at(-1)?.code
        : undefined;
      if (response.status === 424 && code === "ORCID_NOT_FOUND")
        throw new ProfileError("No record found for this ORCID iD.", {
          cause: failure,
        });
      if (response.status === 424 && code === "ORCID_INVALID_ID")
        throw new ProfileError("Enter a valid ORCID iD or link.", {
          cause: failure,
        });
      throw failure;
    }
    return response;
  }
  async function profile(
    path: string,
    init: RequestInit,
    expectedDateOfBirth?: string | null,
  ): Promise<Profile> {
    const fields = [
      "affiliation",
      "location.city",
      "location.country",
      "orcid.id",
    ];
    if (expectedDateOfBirth !== undefined) fields.push("dateOfBirth");
    const data = await (await call(path, fields, init)).json();
    if (
      !hasValidDetails(data) ||
      (data.orcid != null && !isSummary(data.orcid))
    )
      throw new ProfileError("Profile unavailable.");
    if (
      expectedDateOfBirth !== undefined &&
      (data.dateOfBirth ?? null) !== expectedDateOfBirth
    )
      throw new ProfileError(
        "Couldn’t confirm the saved profile. Reload and check your details.",
      );
    const { affiliation, location, orcid } = data;
    return { affiliation, location, orcid };
  }
  async function checkOrcid(expectedId?: string) {
    const current = await profile("me", {});
    if (current.orcid?.id !== expectedId)
      throw new ProfileError(
        "Your ORCID link changed. Reload and check the record.",
      );
  }
  return {
    async preview(id: string, signal?: AbortSignal): Promise<Summary> {
      const result = await (
        await call(`orcid/${encodeURIComponent(id)}/summary`, ["id", "name"], {
          signal,
        })
      ).json();
      if (!isSummary(result) || result.id !== id)
        throw new ProfileError("The record doesn’t match this iD.");
      return result;
    },
    async link(id: string) {
      await checkOrcid();
      const result = await profile("me/orcid/persist", {
        method: "POST",
        body: JSON.stringify({ id }),
      });
      if (result.orcid?.id !== id)
        throw new ProfileError(
          "Couldn’t confirm the link. Reload and try again.",
        );
      return result;
    },
    async unlink(id: string) {
      await checkOrcid(id);
      await call("me/orcid", [], { method: "DELETE" });
    },
    async interests(signal?: AbortSignal): Promise<Interests> {
      const data = await (
        await call(
          "me/keywords",
          ["status", "keywords.value", "keywords.weight", "keywords.source"],
          { signal },
        )
      ).json();
      if (
        ![
          "ok",
          "no_profile",
          "pending",
          "no_keywords",
          "no_queries",
          "error",
        ].includes(data?.status) ||
        (data.keywords != null &&
          (!Array.isArray(data.keywords) ||
            !data.keywords.every(
              (item: { value?: unknown; source?: unknown; weight?: unknown }) =>
                typeof item?.value === "string" &&
                item.value.trim() &&
                (item.source == null || typeof item.source === "string") &&
                (item.weight == null || Number.isFinite(item.weight)),
            )))
      )
        return { status: "error" };
      return data;
    },
    read: (signal?: AbortSignal) => profile("me", { signal }),
    async save({ affiliation, location }: Details, previous: Details) {
      // Gateway clears an omitted date of birth, even though Settings cannot edit it.
      const current = await (
        await call("me", [
          "affiliation",
          "location.city",
          "location.country",
          "dateOfBirth",
        ])
      ).json();
      const dateOfBirth = current?.dateOfBirth ?? null;
      if (
        !hasValidDetails(current) ||
        (dateOfBirth !== null &&
          (typeof dateOfBirth !== "string" ||
            Number.isNaN(Date.parse(dateOfBirth))))
      )
        throw new ProfileError("Profile unavailable.");
      if (!sameDetails(current, previous))
        throw new ProfileError(
          "Your profile changed. Reload before saving your edits.",
        );
      const saved = await profile(
        "me/persist",
        {
          method: "POST",
          body: JSON.stringify({ affiliation, location, dateOfBirth }),
        },
        dateOfBirth,
      );
      if (!sameDetails(saved, { affiliation, location }))
        throw new ProfileError(
          "Couldn’t confirm the saved profile. Reload and check your details.",
        );
      return saved;
    },
  };
}

export function orcidId(input: string) {
  const id = input
    .trim()
    .replace(/^https?:\/\/orcid\.org\//i, "")
    .replace(/\/$/, "")
    .toUpperCase();
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[0-9X]$/.test(id)) return null;
  const digits = id.replaceAll("-", "");
  // ORCID uses ISO 7064 MOD 11-2, with X representing ten.
  const total = Array.from(digits.slice(0, 15)).reduce(
    (sum, digit) => (sum + Number(digit)) * 2,
    0,
  );
  const check = (12 - (total % 11)) % 11;
  return digits[15] === (check === 10 ? "X" : String(check)) ? id : null;
}
