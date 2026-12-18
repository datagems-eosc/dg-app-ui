import { Button } from "@ui/Button";
import { ErrorMessage } from "@ui/ErrorMessage";
import { useCallback, useEffect, useRef, useState } from "react";
import { GatewayError, ownCopy } from "@/lib/gatewayError";
import type { ProfileApi } from "@/lib/userProfile";
import { InterestList } from "./InterestList";
import { OrcidSection } from "./OrcidSection";
import { ProfileForm } from "./ProfileForm";

function useProfileRead<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [state, set] = useState<{ data?: T; error?: unknown }>({});
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    load(signal).then(
      (data) => {
        if (!signal.aborted) set({ data });
      },
      (error) => {
        if (signal.aborted) return;
        const status =
          error instanceof GatewayError ? error.details.status : null;
        set(({ data }) => ({
          error,
          data: status === 401 || status === 403 ? undefined : data,
        }));
      },
    );
    return () => controller.abort();
  }, [load, attempt]);
  return {
    ...state,
    reload: (clear = false) => {
      set(({ data }) => (clear ? {} : { data }));
      retry((n) => n + 1);
    },
  };
}
export function ResearchProfile({
  api,
  notify,
}: {
  api: ProfileApi;
  notify: (message: string) => void;
}) {
  const { data, error, reload } = useProfileRead(api.read);
  const loadInterests = useCallback(
    async (signal: AbortSignal) => {
      const result = await api.interests(signal);
      if (result.status === "error") throw new Error("Interests unavailable");
      return result;
    },
    [api],
  );
  const interests = useProfileRead(loadInterests);
  const activeProfile = useRef<HTMLDivElement>(null);
  return (
    <div ref={activeProfile} className="mt-6 space-y-6 text-sm text-gray-750">
      <section aria-label="Profile">
        <h2 className="border-b border-slate-200 pb-4 text-base font-semibold">
          Profile
        </h2>
        {data ? (
          <ProfileForm
            onSaved={() => {
              if (activeProfile.current) notify("Profile saved");
            }}
            initial={data}
            api={api}
          />
        ) : error ? (
          <div className="flex items-center justify-between gap-3 py-4">
            <span role="alert">
              <ErrorMessage
                error={ownCopy(
                  error,
                  error instanceof GatewayError && error.details.status === 403
                    ? "You don’t have access to this profile."
                    : "Couldn’t load your profile.",
                )}
              />
            </span>
            <Button variant="outline" onClick={() => reload()}>
              Try again
            </Button>
          </div>
        ) : (
          <p role="status" className="py-4">
            Loading profile…
          </p>
        )}
      </section>
      {data && (
        <OrcidSection
          api={api}
          initial={data.orcid}
          onChange={(linked) => {
            if (!activeProfile.current) return;
            notify(linked ? "ORCID record linked" : "ORCID record unlinked");
            interests.reload();
          }}
        />
      )}
      <InterestList
        {...interests}
        reload={() => interests.reload(interests.data?.status === "pending")}
      />
    </div>
  );
}
