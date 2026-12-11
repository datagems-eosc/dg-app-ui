import { describe, expect, it } from "vitest";
import { envelopedWithData } from "./fixtures";
import {
  beginRun,
  clearLanguageRun,
  clearRun,
  invalidateRuns,
  isCurrentRun,
  LANGUAGE_RUN_KEY,
  type LanguageRun,
  readRun,
  type SessionStorageLike,
  saveRun,
} from "./runStore";

const memoryStorage = (initial: Record<string, string> = {}) => {
  const entries = new Map(Object.entries(initial));
  const storage: SessionStorageLike = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
  return { storage, entries };
};

const run: LanguageRun = {
  query: "How is Vienna described?",
  features: {
    termFrequency: true,
    sentimentProfile: false,
    collocations: true,
  },
  result: envelopedWithData,
};

describe("saveRun", () => {
  it("writes a versioned record owned by the principal under language_analysis", () => {
    const { storage, entries } = memoryStorage();

    expect(saveRun(storage, "user-a", run)).toBe(true);
    expect(JSON.parse(entries.get(LANGUAGE_RUN_KEY) ?? "")).toEqual({
      version: 1,
      principalId: "user-a",
      ...run,
    });
    expect(LANGUAGE_RUN_KEY).toBe("language_analysis");
  });

  it.each([
    ["null", null],
    ["blank", "  "],
  ])("stores nothing when the principal is %s", (_, principalId) => {
    const { storage, entries } = memoryStorage();

    expect(saveRun(storage, principalId, run)).toBe(false);
    expect(entries.size).toBe(0);
  });
});

describe("clearRun", () => {
  it("removes the stored run", () => {
    const { storage, entries } = memoryStorage();
    saveRun(storage, "user-a", run);

    clearRun(storage);

    expect(entries.has(LANGUAGE_RUN_KEY)).toBe(false);
  });
});

describe("blocked storage", () => {
  const throwingStorage: SessionStorageLike = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => {
      throw new Error("SecurityError");
    },
  };

  it("is tolerated by every operation", () => {
    expect(saveRun(throwingStorage, "user-a", run)).toBe(false);
    expect(readRun(throwingStorage, "user-a")).toEqual({ kind: "none" });
    expect(() => clearRun(throwingStorage)).not.toThrow();
  });

  it("still reports none when a foreign record cannot be removed", () => {
    const storage: SessionStorageLike = {
      getItem: () => JSON.stringify(run),
      setItem: () => {},
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };

    expect(readRun(storage, "user-a")).toEqual({ kind: "none" });
  });

  it("treats missing storage as no run", () => {
    expect(saveRun(null, "user-a", run)).toBe(false);
    expect(readRun(null, "user-a")).toEqual({ kind: "none" });
    expect(() => clearRun(null)).not.toThrow();
  });
});

describe("readRun", () => {
  const stored = (record: unknown) =>
    memoryStorage({ [LANGUAGE_RUN_KEY]: JSON.stringify(record) });

  it("returns the owner's run", () => {
    const { storage } = memoryStorage();
    saveRun(storage, "user-a", run);

    expect(readRun(storage, "user-a")).toEqual({ kind: "run", run });
  });

  it.each([
    [
      "another principal's record",
      { version: 1, principalId: "user-a", ...run },
    ],
    ["a record stored before this change", run],
    [
      "a record of an unknown version",
      { version: 2, principalId: "user-b", ...run },
    ],
    ["a record that is not an object", ["user-b"]],
  ])("removes %s and returns none", (_, record) => {
    const { storage, entries } = stored(record);

    expect(readRun(storage, "user-b")).toEqual({ kind: "none" });
    expect(entries.has(LANGUAGE_RUN_KEY)).toBe(false);
  });

  it("returns none when nothing is stored", () => {
    expect(readRun(memoryStorage().storage, "user-a")).toEqual({
      kind: "none",
    });
  });

  it("reports invalid JSON as unreadable and keeps the entry", () => {
    const { storage, entries } = memoryStorage({
      [LANGUAGE_RUN_KEY]: "{not json",
    });

    expect(readRun(storage, "user-a")).toEqual({ kind: "unreadable" });
    expect(entries.get(LANGUAGE_RUN_KEY)).toBe("{not json");
  });

  it.each([
    ["null", null],
    ["blank", ""],
  ])(
    "returns none and leaves the entry when the principal is %s",
    (_, principalId) => {
      const { storage, entries } = stored({
        version: 1,
        principalId: "user-a",
        ...run,
      });

      expect(readRun(storage, principalId)).toEqual({ kind: "none" });
      expect(entries.has(LANGUAGE_RUN_KEY)).toBe(true);
    },
  );

  it("fills a missing query and component selection with the defaults", () => {
    const { storage } = stored({
      version: 1,
      principalId: "user-a",
      query: 42,
      result: envelopedWithData,
    });

    expect(readRun(storage, "user-a")).toEqual({
      kind: "run",
      run: {
        query: "",
        features: {
          termFrequency: true,
          sentimentProfile: true,
          collocations: true,
        },
        result: envelopedWithData,
      },
    });
  });
});

describe("run tickets", () => {
  it("keeps only the latest started run current", () => {
    const first = beginRun();
    const second = beginRun();

    expect(isCurrentRun(first)).toBe(false);
    expect(isCurrentRun(second)).toBe(true);
  });

  it("makes the running run stale once runs are invalidated", () => {
    const ticket = beginRun();
    invalidateRuns();

    expect(isCurrentRun(ticket)).toBe(false);
  });

  it("makes the running run stale at sign-out cleanup", () => {
    const ticket = beginRun();
    clearLanguageRun();

    expect(isCurrentRun(ticket)).toBe(false);
  });
});
