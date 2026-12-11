import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { envelopedWithData } from "@/lib/languageAnalysis/fixtures";
import {
  clearLanguageRun,
  LANGUAGE_RUN_KEY,
  type LanguageRun,
  saveRun,
} from "@/lib/languageAnalysis/runStore";

type SessionState = {
  status: "loading" | "authenticated" | "unauthenticated";
  data: { user?: { id?: string } } | null;
};

const sessionState = vi.hoisted(() => ({
  current: { status: "loading", data: null } as SessionState,
}));
vi.mock("next-auth/react", () => ({
  useSession: () => sessionState.current,
}));

import {
  LanguageRunProvider,
  type LanguageRunValue,
  useLanguageRun,
} from "./LanguageRunProvider";

const signedInAs = (id: string): SessionState => ({
  status: "authenticated",
  data: { user: { id } },
});

const run: LanguageRun = {
  query: "How is Vienna described?",
  features: { termFrequency: true, sentimentProfile: true, collocations: true },
  result: envelopedWithData,
};

let latest: LanguageRunValue;
function Probe() {
  latest = useLanguageRun();
  return (
    <p>
      {latest.status} {latest.running ? "running" : "idle"}
    </p>
  );
}

const renderProvider = () =>
  render(
    <LanguageRunProvider>
      <Probe />
    </LanguageRunProvider>,
  );

describe("LanguageRunProvider", () => {
  beforeEach(() => {
    sessionStorage.clear();
    sessionState.current = { status: "loading", data: null };
  });

  it("is unknown while the session loads", () => {
    saveRun(sessionStorage, "user-a", run);
    renderProvider();

    expect(screen.getByText("unknown idle")).toBeInTheDocument();
  });

  it("is none for a signed-in user without a run", async () => {
    sessionState.current = signedInAs("user-a");
    renderProvider();

    expect(await screen.findByText("none idle")).toBeInTheDocument();
  });

  it("exposes the signed-in user's stored run", async () => {
    saveRun(sessionStorage, "user-a", run);
    sessionState.current = signedInAs("user-a");
    renderProvider();

    expect(await screen.findByText("run idle")).toBeInTheDocument();
    expect(latest.run).toEqual(run);
  });

  it("is unreadable when the stored entry is not JSON", async () => {
    sessionStorage.setItem(LANGUAGE_RUN_KEY, "{not json");
    sessionState.current = signedInAs("user-a");
    renderProvider();

    expect(await screen.findByText("unreadable idle")).toBeInTheDocument();
    expect(latest.run).toBeNull();
  });

  it("is none when signed out, even with a stored run", async () => {
    saveRun(sessionStorage, "user-a", run);
    sessionState.current = { status: "unauthenticated", data: null };
    renderProvider();

    expect(await screen.findByText("none idle")).toBeInTheDocument();
  });

  it("marks a run as running until it finishes, then stores it for the user", async () => {
    sessionState.current = signedInAs("user-a");
    renderProvider();
    await screen.findByText("none idle");

    let ticket = 0;
    act(() => {
      ticket = latest.startRun();
    });
    expect(screen.getByText("none running")).toBeInTheDocument();

    let saved = false;
    act(() => {
      saved = latest.finishRun(ticket, run);
    });
    expect(saved).toBe(true);
    expect(screen.getByText("run idle")).toBeInTheDocument();
    expect(
      JSON.parse(sessionStorage.getItem(LANGUAGE_RUN_KEY) ?? "").principalId,
    ).toBe("user-a");
  });

  it("reports a finished run as ready until its Analysis is opened", async () => {
    sessionState.current = signedInAs("user-a");
    renderProvider();
    await screen.findByText("none idle");

    act(() => {
      latest.finishRun(latest.startRun(), run);
    });
    expect(latest.analysisReady).toBe(true);

    act(() => latest.markAnalysisSeen());
    expect(latest.analysisReady).toBe(false);
  });

  it("drops the earlier run's ready news when a new analysis starts", async () => {
    sessionState.current = signedInAs("user-a");
    renderProvider();
    await screen.findByText("none idle");
    act(() => {
      latest.finishRun(latest.startRun(), run);
    });

    act(() => {
      latest.startRun();
    });

    expect(latest.analysisReady).toBe(false);
  });

  it("drops the ready news when the user changes", async () => {
    sessionState.current = signedInAs("user-a");
    const view = renderProvider();
    await screen.findByText("none idle");
    act(() => {
      latest.finishRun(latest.startRun(), run);
    });

    sessionState.current = signedInAs("user-b");
    view.rerender(
      <LanguageRunProvider>
        <Probe />
      </LanguageRunProvider>,
    );

    await screen.findByText("none idle");
    expect(latest.analysisReady).toBe(false);
  });

  it("drops the ready news on sign-out", async () => {
    sessionState.current = signedInAs("user-a");
    const view = renderProvider();
    await screen.findByText("none idle");
    act(() => {
      latest.finishRun(latest.startRun(), run);
    });
    expect(latest.analysisReady).toBe(true);

    sessionState.current = { status: "unauthenticated", data: null };
    view.rerender(
      <LanguageRunProvider>
        <Probe />
      </LanguageRunProvider>,
    );

    await screen.findByText("none idle");
    expect(latest.analysisReady).toBe(false);
  });

  it("is not ready for a stored run found on load or after a failed run", async () => {
    saveRun(sessionStorage, "user-a", run);
    sessionState.current = signedInAs("user-a");
    renderProvider();
    await screen.findByText("run idle");
    expect(latest.analysisReady).toBe(false);

    act(() => latest.failRun(latest.startRun()));
    expect(latest.analysisReady).toBe(false);
  });

  it("returns to the previous state when a run fails", async () => {
    saveRun(sessionStorage, "user-a", run);
    sessionState.current = signedInAs("user-a");
    renderProvider();
    await screen.findByText("run idle");

    let ticket = 0;
    act(() => {
      ticket = latest.startRun();
    });
    expect(screen.getByText("run running")).toBeInTheDocument();
    act(() => latest.failRun(ticket));

    expect(screen.getByText("run idle")).toBeInTheDocument();
    expect(latest.run).toEqual(run);
  });

  it("does not show user A's run to user B in the same tab, and removes it", async () => {
    saveRun(sessionStorage, "user-a", run);
    sessionState.current = signedInAs("user-a");
    const view = renderProvider();
    await screen.findByText("run idle");

    sessionState.current = signedInAs("user-b");
    view.rerender(
      <LanguageRunProvider>
        <Probe />
      </LanguageRunProvider>,
    );

    expect(await screen.findByText("none idle")).toBeInTheDocument();
    expect(latest.run).toBeNull();
    expect(sessionStorage.getItem(LANGUAGE_RUN_KEY)).toBeNull();
  });

  it("stores nothing when no principal is known", async () => {
    sessionState.current = { status: "authenticated", data: { user: {} } };
    renderProvider();
    await screen.findByText("none idle");

    let saved = true;
    act(() => {
      saved = latest.finishRun(latest.startRun(), run);
    });

    expect(saved).toBe(false);
    expect(screen.getByText("none idle")).toBeInTheDocument();
    expect(sessionStorage.getItem(LANGUAGE_RUN_KEY)).toBeNull();
  });
  it("ignores a run that a newer run replaced", async () => {
    sessionState.current = signedInAs("user-a");
    renderProvider();
    await screen.findByText("none idle");

    let first = 0;
    let second = 0;
    act(() => {
      first = latest.startRun();
      second = latest.startRun();
    });
    let saved = true;
    act(() => {
      saved = latest.finishRun(first, run);
      latest.failRun(first);
    });

    expect(saved).toBe(false);
    expect(screen.getByText("none running")).toBeInTheDocument();
    expect(sessionStorage.getItem(LANGUAGE_RUN_KEY)).toBeNull();

    act(() => {
      saved = latest.finishRun(second, run);
    });
    expect(saved).toBe(true);
    expect(screen.getByText("run idle")).toBeInTheDocument();
  });

  it("drops a run that finishes after the user changed", async () => {
    sessionState.current = signedInAs("user-a");
    const view = renderProvider();
    await screen.findByText("none idle");
    let ticket = 0;
    act(() => {
      ticket = latest.startRun();
    });
    const finishStarted = latest.finishRun;

    sessionState.current = signedInAs("user-b");
    view.rerender(
      <LanguageRunProvider>
        <Probe />
      </LanguageRunProvider>,
    );
    await screen.findByText("none idle");

    let saved = true;
    act(() => {
      saved = finishStarted(ticket, run);
    });
    expect(saved).toBe(false);
    expect(sessionStorage.getItem(LANGUAGE_RUN_KEY)).toBeNull();
  });

  it("drops a run that finishes after sign-out", async () => {
    sessionState.current = signedInAs("user-a");
    const view = renderProvider();
    await screen.findByText("none idle");
    let ticket = 0;
    act(() => {
      ticket = latest.startRun();
    });
    const finishStarted = latest.finishRun;

    sessionState.current = { status: "unauthenticated", data: null };
    view.rerender(
      <LanguageRunProvider>
        <Probe />
      </LanguageRunProvider>,
    );
    await screen.findByText("none idle");

    act(() => {
      finishStarted(ticket, run);
    });
    expect(sessionStorage.getItem(LANGUAGE_RUN_KEY)).toBeNull();
  });

  it("removes a stored run once the session is signed out", async () => {
    saveRun(sessionStorage, "user-a", run);
    sessionState.current = { status: "unauthenticated", data: null };
    renderProvider();
    await screen.findByText("none idle");

    expect(sessionStorage.getItem(LANGUAGE_RUN_KEY)).toBeNull();
  });

  it("drops a run that finishes after the sign-out cleanup", async () => {
    sessionState.current = signedInAs("user-a");
    renderProvider();
    await screen.findByText("none idle");
    let ticket = 0;
    act(() => {
      ticket = latest.startRun();
    });

    clearLanguageRun();
    let saved = true;
    act(() => {
      saved = latest.finishRun(ticket, run);
    });

    expect(saved).toBe(false);
    expect(sessionStorage.getItem(LANGUAGE_RUN_KEY)).toBeNull();
  });

  it("drops a run that finishes after the Language area closed", async () => {
    sessionState.current = signedInAs("user-a");
    const view = renderProvider();
    await screen.findByText("none idle");
    let ticket = 0;
    act(() => {
      ticket = latest.startRun();
    });
    const finishStarted = latest.finishRun;

    view.unmount();

    expect(finishStarted(ticket, run)).toBe(false);
    expect(sessionStorage.getItem(LANGUAGE_RUN_KEY)).toBeNull();
  });
});
