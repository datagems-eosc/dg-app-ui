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
} from "./handover";

describe("chatUrlForDatasets", () => {
  it("returns plain /chat for an empty list", () => {
    expect(chatUrlForDatasets([])).toBe("/chat");
  });

  it("carries the dataset IDs in the order chosen", () => {
    expect(chatUrlForDatasets([DATASET_ID, OTHER_DATASET_ID])).toBe(
      `/chat?datasets=${DATASET_ID},${OTHER_DATASET_ID}`,
    );
  });

  it("keeps the first occurrence of a duplicate", () => {
    expect(
      chatUrlForDatasets([OTHER_DATASET_ID, DATASET_ID, OTHER_DATASET_ID]),
    ).toBe(`/chat?datasets=${OTHER_DATASET_ID},${DATASET_ID}`);
  });

  it("drops values that are not dataset IDs", () => {
    expect(
      chatUrlForDatasets(["", "not-an-id", DATASET_ID, "1,2", "<x>"]),
    ).toBe(`/chat?datasets=${DATASET_ID}`);
  });

  it("returns plain /chat when nothing valid remains", () => {
    expect(chatUrlForDatasets(["abc"])).toBe("/chat");
  });
});

const params = (query: string) => new URLSearchParams(query);

describe("readChatSelection", () => {
  it("reads the dataset IDs in order", () => {
    expect(
      readChatSelection(params(`datasets=${DATASET_ID},${OTHER_DATASET_ID}`)),
    ).toEqual([DATASET_ID, OTHER_DATASET_ID]);
  });

  it("round-trips with chatUrlForDatasets", () => {
    const url = chatUrlForDatasets([OTHER_DATASET_ID, DATASET_ID]);
    const query = url.slice(url.indexOf("?") + 1);
    expect(readChatSelection(params(query))).toEqual([
      OTHER_DATASET_ID,
      DATASET_ID,
    ]);
  });

  it.each([
    ["missing parameter", ""],
    ["empty value", "datasets="],
    ["whitespace", "datasets=%20%20"],
    ["non-GUID", "datasets=abc,123"],
    ["garbled", "datasets=%E0%A4%A,,;;"],
  ])("returns [] for a %s", (_label, query) => {
    expect(readChatSelection(params(query))).toEqual([]);
  });

  it("drops only the bad entries and duplicates", () => {
    expect(
      readChatSelection(
        params(`datasets=nope,${DATASET_ID},,${DATASET_ID.toUpperCase()}`),
      ),
    ).toEqual([DATASET_ID]);
  });

  it("returns [] without search params", () => {
    expect(readChatSelection(null)).toEqual([]);
    expect(readChatSelection(undefined)).toEqual([]);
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

  it("keeps up to the limit in the address", () => {
    const url = selection.chatUrlForDatasets(ids(MAX_URL_DATASETS));
    expect(url.startsWith("/chat?datasets=")).toBe(true);
    expect(storage.length).toBe(0);
  });

  it("stores a longer list tab-locally and puts only a reference in the address", () => {
    const list = ids(MAX_URL_DATASETS + 1);
    const url = selection.chatUrlForDatasets(list);
    expect(url).toBe("/chat?selection=ref-1");
    expect(selection.readChatSelection(queryOf(url))).toEqual(list);
  });

  it("keeps a selection longer than the address limit whole", () => {
    const list = ids(MAX_HANDOVER_DATASETS + 5);
    const url = selection.chatUrlForDatasets(list);
    expect(selection.readChatSelection(queryOf(url))).toEqual(list);
  });

  it("still resolves the reference just before it expires", () => {
    const list = ids(60);
    const url = selection.chatUrlForDatasets(list);
    now += SELECTION_TTL_MS;
    expect(selection.readChatSelection(queryOf(url))).toEqual(list);
  });

  it("reads an expired reference as empty", () => {
    const url = selection.chatUrlForDatasets(ids(60));
    now += SELECTION_TTL_MS + 1;
    expect(selection.readChatSelection(queryOf(url))).toEqual([]);
  });

  it("reads an unknown reference as empty", () => {
    expect(selection.readChatSelection(params("selection=nope"))).toEqual([]);
  });

  it("reads a corrupted stored entry as empty", () => {
    const url = selection.chatUrlForDatasets(ids(60));
    for (const key of storage.data.keys()) storage.data.set(key, "{oops");
    expect(selection.readChatSelection(queryOf(url))).toEqual([]);
  });

  it("re-validates stored IDs", () => {
    const url = selection.chatUrlForDatasets(ids(60));
    for (const key of storage.data.keys()) {
      storage.data.set(
        key,
        JSON.stringify({
          ids: ["bad", DATASET_ID, DATASET_ID],
          createdAt: now,
        }),
      );
    }
    expect(selection.readChatSelection(queryOf(url))).toEqual([DATASET_ID]);
  });

  it("prunes entries older than 24 hours on write", () => {
    selection.chatUrlForDatasets(ids(60));
    now += SELECTION_TTL_MS + 1;
    const url = selection.chatUrlForDatasets(ids(70));
    expect(storage.length).toBe(1);
    expect(selection.readChatSelection(queryOf(url))).toHaveLength(70);
  });

  it("leaves unrelated storage keys alone when pruning", () => {
    storage.setItem("lastConversationId", "c-1");
    selection.chatUrlForDatasets(ids(60));
    now += SELECTION_TTL_MS + 1;
    selection.chatUrlForDatasets(ids(60));
    expect(storage.getItem("lastConversationId")).toBe("c-1");
  });

  it("falls back to the address form when storage refuses the write", () => {
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    const list = ids(60);
    const url = selection.chatUrlForDatasets(list);
    expect(url).toBe(`/chat?datasets=${list.join(",")}`);
  });

  it("falls back to the address form when storage is unavailable", () => {
    const blocked = createChatSelection({
      storage: () => {
        throw new Error("SecurityError");
      },
    });
    const list = ids(60);
    expect(blocked.chatUrlForDatasets(list)).toBe(
      `/chat?datasets=${list.join(",")}`,
    );
    expect(blocked.readChatSelection(params("selection=ref-1"))).toEqual([]);
  });
});

describe("hand-over size limit", () => {
  it("reads at most the limit from a hand-edited address, keeping the first", () => {
    const all = ids(MAX_HANDOVER_DATASETS + 5);
    const read = readChatSelection(
      new URLSearchParams({ datasets: all.join(",") }),
    );

    expect(read).toEqual(all.slice(0, MAX_HANDOVER_DATASETS));
  });
});
