import { beforeEach, describe, expect, it } from "vitest";
import {
  DATASET_ID,
  OTHER_DATASET_ID,
} from "@/lib/datasetPermissions/fixtures";
import {
  chatUrlForDatasets,
  createChatSelection,
  MAX_HANDOVER_DATASETS,
  MAX_URL_DATASETS,
  readChatSelection,
  SELECTION_TTL_MS,
  type SearchParamsLike,
} from "./handover";

const toChat = (list: readonly string[]) => chatUrlForDatasets(list, null);
const fromAddress = (query: SearchParamsLike | null | undefined) =>
  readChatSelection(query, null);

describe("chatUrlForDatasets", () => {
  it("returns plain /chat for an empty list", () => {
    expect(toChat([])).toBe("/chat");
  });

  it("carries the dataset IDs in the order chosen", () => {
    expect(toChat([DATASET_ID, OTHER_DATASET_ID])).toBe(
      `/chat?datasets=${DATASET_ID},${OTHER_DATASET_ID}`,
    );
  });

  it("keeps the first occurrence of a duplicate", () => {
    expect(toChat([OTHER_DATASET_ID, DATASET_ID, OTHER_DATASET_ID])).toBe(
      `/chat?datasets=${OTHER_DATASET_ID},${DATASET_ID}`,
    );
  });

  it("drops values that are not dataset IDs", () => {
    expect(toChat(["", "not-an-id", DATASET_ID, "1,2", "<x>"])).toBe(
      `/chat?datasets=${DATASET_ID}`,
    );
  });

  it("returns plain /chat when nothing valid remains", () => {
    expect(toChat(["abc"])).toBe("/chat");
  });
});

const params = (query: string) => new URLSearchParams(query);

describe("readChatSelection", () => {
  it("reads the dataset IDs in order", () => {
    expect(
      fromAddress(params(`datasets=${DATASET_ID},${OTHER_DATASET_ID}`)),
    ).toEqual([DATASET_ID, OTHER_DATASET_ID]);
  });

  it("round-trips with chatUrlForDatasets", () => {
    const url = toChat([OTHER_DATASET_ID, DATASET_ID]);
    const query = url.slice(url.indexOf("?") + 1);
    expect(fromAddress(params(query))).toEqual([OTHER_DATASET_ID, DATASET_ID]);
  });

  it.each([
    ["missing parameter", ""],
    ["empty value", "datasets="],
    ["whitespace", "datasets=%20%20"],
    ["non-GUID", "datasets=abc,123"],
    ["garbled", "datasets=%E0%A4%A,,;;"],
  ])("returns [] for a %s", (_label, query) => {
    expect(fromAddress(params(query))).toEqual([]);
  });

  it("drops only the bad entries and duplicates", () => {
    expect(
      fromAddress(
        params(`datasets=nope,${DATASET_ID},,${DATASET_ID.toUpperCase()}`),
      ),
    ).toEqual([DATASET_ID]);
  });

  it("returns [] without search params", () => {
    expect(fromAddress(null)).toEqual([]);
    expect(fromAddress(undefined)).toEqual([]);
  });
});

const guid = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const ids = (count: number) => Array.from({ length: count }, (_, i) => guid(i));
const queryOf = (url: string) =>
  new URLSearchParams(url.includes("?") ? url.slice(url.indexOf("?") + 1) : "");

class MemoryStorage {
  data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

describe("long hand-over lists", () => {
  let now: number;
  let storage: MemoryStorage;
  let selection: ReturnType<typeof createChatSelection>;

  beforeEach(() => {
    now = 1_000_000;
    storage = new MemoryStorage();
    let n = 0;
    selection = createChatSelection({
      storage: () => storage,
      now: () => now,
      randomId: () => `ref-${++n}`,
    });
  });

  const ME = "principal-1";
  const urlFor = (list: readonly string[]) =>
    selection.chatUrlForDatasets(list, ME);
  const read = (query: URLSearchParams) =>
    selection.readChatSelection(query, ME);

  it("keeps a stored list for the user who chose it", () => {
    const list = ids(60);
    const url = urlFor(list);
    expect(selection.readChatSelection(queryOf(url), ME)).toEqual(list);
  });

  it("does not give a stored list to another user", () => {
    const url = urlFor(ids(60));
    expect(selection.readChatSelection(queryOf(url), "principal-2")).toEqual(
      [],
    );
  });

  it("does not give a stored list to a signed-out reader", () => {
    const url = urlFor(ids(60));
    expect(selection.readChatSelection(queryOf(url), null)).toEqual([]);
  });

  it("puts a long list in the address when nobody is signed in", () => {
    const list = ids(60);
    expect(selection.chatUrlForDatasets(list, null)).toBe(
      `/chat?datasets=${list.join(",")}`,
    );
    expect(storage.length).toBe(0);
  });

  it("reads a stored entry without an owner as empty", () => {
    const url = urlFor(ids(60));
    for (const key of storage.data.keys()) {
      storage.data.set(key, JSON.stringify({ ids: ids(60), createdAt: now }));
    }
    expect(read(queryOf(url))).toEqual([]);
  });

  it("keeps up to the limit in the address", () => {
    const url = urlFor(ids(MAX_URL_DATASETS));
    expect(url.startsWith("/chat?datasets=")).toBe(true);
    expect(storage.length).toBe(0);
  });

  it("stores a longer list tab-locally and puts only a reference in the address", () => {
    const list = ids(MAX_URL_DATASETS + 1);
    const url = urlFor(list);
    expect(url).toBe("/chat?selection=ref-1");
    expect(read(queryOf(url))).toEqual(list);
  });

  it("keeps a selection longer than the address limit whole", () => {
    const list = ids(MAX_HANDOVER_DATASETS + 5);
    const url = urlFor(list);
    expect(read(queryOf(url))).toEqual(list);
  });

  it("still resolves the reference just before it expires", () => {
    const list = ids(60);
    const url = urlFor(list);
    now += SELECTION_TTL_MS;
    expect(read(queryOf(url))).toEqual(list);
  });

  it("reads an expired reference as empty", () => {
    const url = urlFor(ids(60));
    now += SELECTION_TTL_MS + 1;
    expect(read(queryOf(url))).toEqual([]);
  });

  it("reads an unknown reference as empty", () => {
    expect(read(params("selection=nope"))).toEqual([]);
  });

  it("reads a corrupted stored entry as empty", () => {
    const url = urlFor(ids(60));
    for (const key of storage.data.keys()) storage.data.set(key, "{oops");
    expect(read(queryOf(url))).toEqual([]);
  });

  it("re-validates stored IDs", () => {
    const url = urlFor(ids(60));
    for (const key of storage.data.keys()) {
      storage.data.set(
        key,
        JSON.stringify({
          ids: ["bad", DATASET_ID, DATASET_ID],
          createdAt: now,
          principalId: ME,
        }),
      );
    }
    expect(read(queryOf(url))).toEqual([DATASET_ID]);
  });

  it("prunes entries older than 24 hours on write", () => {
    urlFor(ids(60));
    now += SELECTION_TTL_MS + 1;
    const url = urlFor(ids(70));
    expect(storage.length).toBe(1);
    expect(read(queryOf(url))).toHaveLength(70);
  });

  it("leaves unrelated storage keys alone when pruning", () => {
    storage.setItem("lastConversationId", "c-1");
    urlFor(ids(60));
    now += SELECTION_TTL_MS + 1;
    urlFor(ids(60));
    expect(storage.getItem("lastConversationId")).toBe("c-1");
  });

  it("clears every stored list and nothing else", () => {
    storage.setItem("lastConversationId", "c-1");
    const first = urlFor(ids(60));
    const second = urlFor(ids(70));

    selection.clearStoredHandovers();

    expect(read(queryOf(first))).toEqual([]);
    expect(read(queryOf(second))).toEqual([]);
    expect(storage.length).toBe(1);
    expect(storage.getItem("lastConversationId")).toBe("c-1");
  });

  it("never throws when clearing without storage", () => {
    const blocked = createChatSelection({
      storage: () => {
        throw new Error("SecurityError");
      },
    });
    expect(() => blocked.clearStoredHandovers()).not.toThrow();
  });

  it("falls back to the address form when storage refuses the write", () => {
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    const list = ids(60);
    const url = urlFor(list);
    expect(url).toBe(`/chat?datasets=${list.join(",")}`);
  });

  it("falls back to the address form when storage is unavailable", () => {
    const blocked = createChatSelection({
      storage: () => {
        throw new Error("SecurityError");
      },
    });
    const list = ids(60);
    expect(blocked.chatUrlForDatasets(list, ME)).toBe(
      `/chat?datasets=${list.join(",")}`,
    );
    expect(blocked.readChatSelection(params("selection=ref-1"), ME)).toEqual(
      [],
    );
  });
});

describe("hand-over size limit", () => {
  it("reads at most the limit from a hand-edited address, keeping the first", () => {
    const all = ids(MAX_HANDOVER_DATASETS + 5);
    const read = fromAddress(new URLSearchParams({ datasets: all.join(",") }));

    expect(read).toEqual(all.slice(0, MAX_HANDOVER_DATASETS));
  });
});

describe("handoverQuery", () => {
  const ME = "principal-1";
  let storage: MemoryStorage;
  let selection: ReturnType<typeof createChatSelection>;

  beforeEach(() => {
    storage = new MemoryStorage();
    let n = 0;
    selection = createChatSelection({
      storage: () => storage,
      now: () => 1_000_000,
      randomId: () => `ref-${++n}`,
    });
  });

  const queryAfter = (query: string, list: readonly string[]) =>
    selection.handoverQuery(new URLSearchParams(query), list, ME);
  const queryOfUrl = (url: string) => url.slice(url.indexOf("?") + 1);

  it("keeps the rest of the address and replaces the datasets", () => {
    expect(
      queryAfter(`tab=x&datasets=${DATASET_ID},${OTHER_DATASET_ID}`, [
        OTHER_DATASET_ID,
      ]),
    ).toBe(`tab=x&datasets=${OTHER_DATASET_ID}`);
  });

  it("drops the hand-over once nothing is selected", () => {
    expect(queryAfter(`datasets=${DATASET_ID}&tab=x`, [])).toBe("tab=x");
  });

  it("rewrites the stored list behind the address instead of adding one", () => {
    const query = queryOfUrl(selection.chatUrlForDatasets(ids(60), ME));
    const shorter = ids(55);

    const next = queryAfter(query, shorter);

    expect(next).toBe(query);
    expect(storage.length).toBe(1);
    expect(selection.readChatSelection(new URLSearchParams(next), ME)).toEqual(
      shorter,
    );
  });

  it("stores another user's reference under a new one", () => {
    const query = queryOfUrl(
      selection.chatUrlForDatasets(ids(60), "principal-2"),
    );

    expect(queryAfter(query, ids(55))).toBe("selection=ref-2");
    expect(
      selection.readChatSelection(new URLSearchParams(query), "principal-2"),
    ).toEqual(ids(60));
  });

  it("moves a list cut to the address limit back into the address", () => {
    const query = queryOfUrl(selection.chatUrlForDatasets(ids(60), ME));
    const list = ids(MAX_URL_DATASETS);

    expect(queryAfter(query, list)).toBe(`datasets=${list.join(",")}`);
  });
});
