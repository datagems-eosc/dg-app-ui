import { describe, expect, it } from "vitest";
import {
  chipsThatFit,
  cutAddress,
  cutEnd,
  cutMiddle,
  displayNames,
  fitsOnOneRow,
  presentValues,
  sameAddress,
  shortUrl,
  webUrl,
} from "./datasetOverview";

describe("presentValues", () => {
  it("drops blanks and case-insensitive repeats, keeping the first spelling", () => {
    expect(
      presentValues([" Climate", "", undefined, "climate", "  ", "EU"]),
    ).toEqual(["Climate", "EU"]);
  });

  it("is empty for a missing list", () => {
    expect(presentValues(undefined)).toEqual([]);
  });
});

describe("displayNames", () => {
  it("names one language code in full", () => {
    expect(displayNames("en", "language")).toEqual(["English"]);
  });

  it("splits the mapper's comma-joined codes and names each", () => {
    expect(displayNames("en, el,PL", "language")).toEqual([
      "English",
      "Greek",
      "Polish",
    ]);
    expect(displayNames("gr,pt, us", "region")).toEqual([
      "Greece",
      "Portugal",
      "United States",
    ]);
  });

  it("keeps names already written out and drops repeats", () => {
    expect(displayNames("English,en,Greek", "language")).toEqual([
      "English",
      "Greek",
    ]);
    expect(displayNames("GR,Greece", "region")).toEqual(["Greece"]);
  });

  it.each([undefined, "", "   ", "None", "none, ,", "zz", "xx,qq"])(
    "says nothing for absent or unknown codes %j",
    (value) => {
      expect(displayNames(value, "language")).toEqual([]);
      expect(displayNames(value, "region")).toEqual([]);
    },
  );
});

describe("webUrl", () => {
  it.each([
    ["https://example.org/a", "https://example.org/a"],
    ["  http://example.org  ", "http://example.org"],
    ["HTTPS://EXAMPLE.ORG", "HTTPS://EXAMPLE.ORG"],
  ])("accepts web address %j", (value, expected) => {
    expect(webUrl(value)).toBe(expected);
  });

  it.each([
    undefined,
    "",
    "CC BY 4.0",
    "javascript:alert(1)",
    "ftp://example.org",
    "www.example.org",
    "https://",
    "https:// not a url",
    "https://user:secret@example.org/data",
    "https://user@example.org",
    "https://:secret@example.org",
  ])("does not link %j", (value) => {
    expect(webUrl(value)).toBeUndefined();
  });
});

describe("sameAddress", () => {
  it("treats a trailing slash, scheme and host case as the same address", () => {
    expect(
      sameAddress("https://Example.org/data/", "http://example.org/data"),
    ).toBe(true);
  });

  it("keeps different paths and absent values apart", () => {
    expect(sameAddress("https://example.org/a", "https://example.org/b")).toBe(
      false,
    );
    expect(sameAddress(undefined, undefined)).toBe(false);
  });
});

describe("shortUrl", () => {
  it("drops the scheme, www and a trailing slash", () => {
    expect(shortUrl("https://www.github.com/google-deepmind/AQuA/")).toBe(
      "github.com/google-deepmind/AQuA",
    );
  });
});

describe("cutAddress", () => {
  const fitsChars = (max: number) => (value: string) => value.length <= max;
  const address =
    "archive.ics.uci.edu/dataset/544/estimation+of+obesity+levels";

  it("returns an address that fits unchanged", () => {
    expect(cutAddress("example.org/a", fitsChars(40))).toBe("example.org/a");
  });

  it("keeps the whole host and cuts the path in the middle", () => {
    const cut = cutAddress(address, fitsChars(40));
    expect(cut.length).toBeLessThanOrEqual(40);
    expect(cut).toMatch(/^archive\.ics\.uci\.edu\/[^…]*…[^…]*levels$/);
  });

  it("keeps the host when no part of the path fits", () => {
    expect(cutAddress(address, fitsChars(21))).toBe("archive.ics.uci.edu/…");
    expect(cutAddress(address, fitsChars(20))).toBe("archive.ics.uci.edu…");
  });

  it.each([
    "data.example.org?dataset=obesity-levels-estimation-2019",
    "data.example.org#section-obesity-levels-estimation",
    "data.example.org:8080?dataset=obesity-levels-estimation",
  ])(
    "keeps the whole host of %s when only a query or fragment follows",
    (text) => {
      const host = text.match(/^[^/?#]+/)?.[0] ?? "";
      for (const max of [host.length + 1, host.length + 12]) {
        const cut = cutAddress(text, fitsChars(max));
        expect(cut.length).toBeLessThanOrEqual(max);
        expect(cut.startsWith(host)).toBe(true);
      }
    },
  );

  it("cuts a host that alone does not fit, keeping its start and end", () => {
    const cut = cutAddress(address, fitsChars(12));
    expect(cut.length).toBeLessThanOrEqual(12);
    expect(cut).toContain("…");
  });
});

describe("cutMiddle", () => {
  const fitsChars = (max: number) => (value: string) => value.length <= max;

  it("returns text that fits unchanged", () => {
    expect(cutMiddle("example.org/a", fitsChars(40))).toBe("example.org/a");
  });

  it("keeps the start and the end around one ellipsis", () => {
    const text = "archive.ics.uci.edu/dataset/544/estimation+of+obesity+levels";
    const cut = cutMiddle(text, fitsChars(30));
    expect(cut.length).toBeLessThanOrEqual(30);
    expect(cut.length).toBeGreaterThanOrEqual(28);
    expect(cut).toMatch(/^archive\.ics\.[^…]*…[^…]*levels$/);
    expect(cut.split("…")).toHaveLength(2);
  });

  it("still shows an ending when almost nothing fits", () => {
    expect(cutMiddle("abcdefghijklmnopqrstuvwxyz", fitsChars(2))).toBe("…wxyz");
  });
});

describe("cutEnd", () => {
  const fitsChars = (max: number) => (value: string) => value.length <= max;

  it("returns text that fits unchanged", () => {
    expect(cutEnd("Hourly weather.", fitsChars(40))).toBe("Hourly weather.");
  });

  it("keeps whole words before the ellipsis", () => {
    expect(cutEnd("Hourly temperature and humidity", fitsChars(12))).toBe(
      "Hourly…",
    );
  });

  it("drops punctuation left after the last whole word", () => {
    expect(cutEnd("Across Basel and the region, cleaned", fitsChars(32))).toBe(
      "Across Basel and the region…",
    );
  });

  it("cuts inside a word that is longer than the room", () => {
    expect(cutEnd("Temperaturmessstationsdaten", fitsChars(8))).toBe(
      "Tempera…",
    );
  });

  it.each([
    ["a comma", "Hourly temperature, humidity and wind", 20],
    ["a full stop", "Hourly temperature. Humidity and wind", 20],
    ["a question mark", "Hourly temperature? Humidity and wind", 20],
    ["an exclamation mark", "Hourly temperature! Humidity and wind", 20],
    ["a colon or semicolon", "Hourly temperature:; humidity and wind", 21],
  ])("drops %s and spaces left before the ellipsis", (_, text, max) => {
    expect(cutEnd(text, fitsChars(max))).toBe("Hourly temperature…");
  });

  it("shows the ellipsis alone when nothing else fits", () => {
    expect(cutEnd("Hourly temperature", fitsChars(1))).toBe("…");
  });

  it("cuts a long run of punctuation before a word quickly", () => {
    const dots = ".".repeat(100000);
    const started = performance.now();

    const cut = cutEnd(`${dots}x more words`, fitsChars(100003));

    expect(performance.now() - started).toBeLessThan(1500);
    expect(cut).toBe(`${dots}x…`);
  });
});

describe("chipsThatFit", () => {
  // Chips 100 px wide in a 320 px row: three per line with 6 px gaps.
  const chips = (count: number) => Array.from({ length: count }, () => 100);

  it("shows every chip that fits in two lines", () => {
    expect(chipsThatFit(chips(6), 320, 2)).toBe(6);
  });

  it("folds as soon as a third line is needed, leaving room for +N more", () => {
    // Line two keeps two chips, so "+N more" fits after them.
    expect(chipsThatFit(chips(7), 320, 2)).toBe(5);
  });

  it("puts +N more alone on line two when no chip there leaves room for it", () => {
    const wide = [300, 300, 300];
    expect(chipsThatFit(wide, 320, 2)).toBe(1);
  });

  it("still fills two lines when the last chip leaves room for +N more", () => {
    // One chip a line; 200 + 6 + 84 = 290 fits in 320 beside the second.
    expect(chipsThatFit([200, 200, 200], 320, 2)).toBe(2);
  });

  it("makes room for the measured toggle width", () => {
    // Two chips on line two (206 px) leave 114 px, not enough for 120 + 6.
    expect(chipsThatFit(chips(7), 320, 2, 120)).toBe(4);
  });

  it("shows one chip even when it is wider than the row", () => {
    expect(chipsThatFit([900], 320, 2)).toBe(1);
  });

  it("handles an empty list", () => {
    expect(chipsThatFit([], 320, 2)).toBe(0);
  });
});

describe("fitsOnOneRow", () => {
  const row = { card: 358, row: 326, title: 120, state: 130 };

  it("puts title, state and action on one row on a phone card when they fit", () => {
    // 120 + 8 + 130 + 8 + 60 = 326
    expect(fitsOnOneRow({ ...row, action: 60 })).toBe(true);
  });

  it("stacks when one more pixel is needed", () => {
    expect(fitsOnOneRow({ ...row, action: 61 })).toBe(false);
  });

  it("counts one gap only when there is no action", () => {
    expect(fitsOnOneRow({ ...row, state: 198 })).toBe(true);
    expect(fitsOnOneRow({ ...row, state: 199 })).toBe(false);
  });

  it("stacks on a card from 576 px, where the sections sit side by side", () => {
    expect(fitsOnOneRow({ ...row, card: 575, action: 0 })).toBe(true);
    expect(fitsOnOneRow({ ...row, card: 576, action: 0 })).toBe(false);
  });

  it("stacks before layout exists", () => {
    expect(fitsOnOneRow({ card: 0, row: 0, title: 0, state: 0 })).toBe(false);
  });
});
