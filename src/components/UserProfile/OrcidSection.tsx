import { Button } from "@ui/Button";
import { ErrorMessage } from "@ui/ErrorMessage";
import { Input } from "@ui/Input";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ownCopy, type ShownError } from "@/lib/gatewayError";
import {
  orcidId,
  type ProfileApi,
  ProfileError,
  type Summary,
} from "@/lib/userProfile";
import styles from "./OrcidSection.module.css";

export function OrcidSection({
  api,
  initial,
  onChange,
}: {
  api: ProfileApi;
  initial?: Summary;
  onChange: (linked: boolean) => void;
}) {
  const [step, setStep] = useState<"entry" | "preview" | "linked" | "remove">(
    initial ? "linked" : "entry",
  );
  const [saving, setSaving] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const previous = useRef(step);
  useLayoutEffect(() => {
    const node = stage.current;
    if (!node || previous.current === step) return;
    previous.current = step;
    node
      .querySelector<HTMLElement>(`[data-focus="${step}"]`)
      ?.focus({ preventScroll: true });
  }, [step]);
  const removing = step === "remove";
  function move(next: typeof step) {
    setError(undefined);
    setStep(next);
  }
  async function confirm() {
    if (saving || !record) return;
    setSaving(true);
    setError(undefined);
    try {
      if (step === "preview") {
        await api.link(record.id);
        move("linked");
        onChange(true);
      } else if (step === "remove") {
        await api.unlink();
        edit("");
        move("entry");
        onChange(false);
      }
    } catch (reason) {
      setError(
        ownCopy(
          reason,
          reason instanceof ProfileError
            ? reason.message
            : step === "preview"
              ? "Couldn’t link this record."
              : "Couldn’t unlink this record.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }
  const [value, setValue] = useState("");
  const [record, setRecord] = useState(initial);
  const [error, setError] = useState<ShownError>();
  const [pending, setPending] = useState(false);
  const lookup = useRef<AbortController | null>(null);
  useEffect(() => () => lookup.current?.abort(), []);
  function edit(text: string) {
    lookup.current?.abort();
    setPending(false);
    setError(undefined);
    setValue(text);
  }
  async function preview() {
    if (pending) return;
    const id = orcidId(value);
    if (!id) return setError({ text: "Enter a valid ORCID iD or link." });
    const controller = new AbortController();
    lookup.current = controller;
    setPending(true);
    setError(undefined);
    try {
      const result = await api.preview(id, controller.signal);
      if (!controller.signal.aborted) {
        setRecord(result);
        move("preview");
      }
    } catch (reason) {
      if (!controller.signal.aborted)
        setError(
          ownCopy(
            reason,
            reason instanceof ProfileError
              ? reason.message
              : "Couldn’t load the record.",
          ),
        );
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return (
    <section aria-label="ORCID">
      <h2 className="border-b border-slate-200 pb-4 text-base font-semibold">
        ORCID
      </h2>
      <div className="grid gap-3 pt-4 sm:grid-cols-3">
        <div className="grid items-center self-start font-medium sm:min-h-10">
          <span className={styles.fade} aria-hidden={removing}>
            {step === "entry" ? "iD or link" : "Record"}
          </span>
          <span
            className={styles.fade}
            aria-hidden={!removing}
            id="unlink-question"
          >
            Unlink this ORCID record?
          </span>
        </div>
        <div ref={stage} className="min-w-0 sm:col-span-2">
          <div className={`-m-1 ${styles.swap}`} data-entry={step === "entry"}>
            <div inert={step !== "entry"} aria-hidden={step !== "entry"}>
              <div className="p-1">
                <form
                  className="relative"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void preview();
                  }}
                >
                  <Input
                    data-focus="entry"
                    name="orcid"
                    aria-label="iD or link"
                    placeholder="0000-0002-1825-0097"
                    value={value}
                    onChange={(event) => edit(event.target.value)}
                    size="large"
                    className="pr-28"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    className="absolute right-1 top-1 h-8 transition-[opacity,transform] duration-150 disabled:translate-x-1 disabled:opacity-0 motion-reduce:transition-none"
                    disabled={!value.trim()}
                    busy={pending}
                  >
                    {pending ? "Loading…" : "Continue"}
                  </Button>
                </form>
              </div>
            </div>
            <div inert={step === "entry"} aria-hidden={step === "entry"}>
              <div className="p-1">
                <div className="flex min-h-10 flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3">
                    {record?.name && (
                      <strong className="text-base font-semibold wrap-anywhere">
                        {record.name}
                      </strong>
                    )}
                    <span className="text-gray-650">{record?.id}</span>
                  </div>
                  <div
                    className="ml-auto grid inert:hidden"
                    inert={step === "preview" || step === "entry"}
                    aria-hidden={step === "preview" || step === "entry"}
                  >
                    <div
                      className={styles.fade}
                      aria-hidden={removing}
                      inert={removing}
                    >
                      <Button
                        data-focus="linked"
                        variant="outline"
                        className="px-3 !text-red-550"
                        onClick={() => move("remove")}
                      >
                        Unlink
                      </Button>
                    </div>
                    <div
                      className={styles.fade}
                      aria-hidden={!removing}
                      inert={!removing}
                    >
                      <Button
                        variant="outline"
                        className="px-3 !text-red-550"
                        busy={saving}
                        onClick={confirm}
                      >
                        Unlink
                      </Button>
                      <Button
                        variant="outline"
                        className="px-3"
                        data-focus="remove"
                        aria-describedby="unlink-question"
                        disabled={saving}
                        onClick={() => move("linked")}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                </div>
                <div
                  className={styles.expand}
                  inert={step !== "preview"}
                  aria-hidden={step !== "preview"}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-3 py-1">
                      <span>Is this your record?</span>
                      <div className="ml-auto flex gap-2">
                        <Button
                          variant="outline"
                          data-focus="preview"
                          disabled={saving}
                          onClick={() => move("entry")}
                        >
                          Cancel
                        </Button>
                        <Button busy={saving} onClick={confirm}>
                          Save
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-red-550">
              <ErrorMessage error={error} />
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
