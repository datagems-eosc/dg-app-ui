import { Button } from "@ui/Button";
import { ErrorMessage } from "@ui/ErrorMessage";
import { Input } from "@ui/Input";
import { useState } from "react";
import { ownCopy, type ShownError } from "@/lib/gatewayError";
import type { Details, ProfileApi } from "@/lib/userProfile";

function fields(details: Details) {
  return {
    affiliation: details.affiliation === "unknown" ? "" : details.affiliation,
    city: details.location?.city ?? "",
    country: details.location?.country ?? "",
  };
}
export function ProfileForm({
  initial,
  onSaved,
  api,
}: {
  initial: Details;
  onSaved: () => void;
  api: ProfileApi;
}) {
  const [saved, setSaved] = useState(() => fields(initial));
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ShownError>();
  const dirty =
    draft.affiliation !== saved.affiliation ||
    draft.city !== saved.city ||
    draft.country !== saved.country;
  function edit(next: typeof draft) {
    setError(undefined);
    setDraft(next);
  }
  async function save() {
    if (busy || !dirty) return;
    const city = draft.city.trim();
    const country = draft.country.trim();
    const affiliation = draft.affiliation.trim();
    if (!affiliation || affiliation === "unknown")
      return setError({ text: "Enter your affiliation." });
    if (Boolean(city) !== Boolean(country))
      return setError({ text: "Enter both city and country." });
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.save({
        affiliation,
        location: city ? { city, country } : null,
      });
      const next = fields(result);
      if (
        next.affiliation !== affiliation ||
        next.city !== city ||
        next.country !== country
      ) {
        setError({
          text: "Your changes weren’t confirmed. Check your details and try again.",
        });
        return;
      }
      setSaved(next);
      setDraft(next);
      onSaved();
    } catch (reason) {
      setError(ownCopy(reason, "Couldn’t save your profile."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      noValidate
    >
      <div className="grid items-center gap-3 border-b border-slate-200 py-4 sm:grid-cols-3">
        <label className="font-medium" htmlFor="affiliation">
          Affiliation
        </label>
        <div className="sm:col-span-2">
          <Input
            name="affiliation"
            placeholder="University or organisation"
            aria-required="true"
            size="large"
            disabled={busy}
            value={draft.affiliation}
            onChange={(event) =>
              edit({ ...draft, affiliation: event.target.value })
            }
          />
        </div>
      </div>
      <div className="grid items-center gap-3 pt-4 sm:grid-cols-3">
        <span className="font-medium">Location</span>
        <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
          {(["city", "country"] as const).map((field) => (
            <Input
              key={field}
              name={field}
              label={field === "city" ? "City" : "Country"}
              size="large"
              disabled={busy}
              value={draft[field]}
              onChange={(event) =>
                edit({ ...draft, [field]: event.target.value })
              }
            />
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-right text-red-550">
          <ErrorMessage error={error} />
        </p>
      )}
      <div
        inert={!dirty}
        className="grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-200 ease-out inert:grid-rows-[0fr] inert:opacity-0 motion-reduce:transition-none"
      >
        <div className="overflow-hidden">
          <div className="flex justify-end gap-2 px-1 pb-1 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => edit(saved)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !dirty}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}
