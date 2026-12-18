import { describe, expect, it } from "vitest";
import { journalHref, paramsFromRecord, parseJournalUrl, type JournalUrl } from "../url";

const defaults: JournalUrl = {
  page: 1,
  size: 30,
  q: "",
  sort: "new",
  category: "",
  minRating: 0,
  flavor: "",
  sel: null,
  pour: null,
  cmp: [],
  cv: false,
};

describe("parseJournalUrl", () => {
  it("uses defaults for missing parameters", () => {
    expect(parseJournalUrl(new URLSearchParams())).toEqual(defaults);
  });

  it.each(["0", "-1", "1.5", "abc", "2x", "NaN", "Infinity", ""])(
    "defaults invalid page %j to 1",
    (page) => {
      expect(parseJournalUrl(new URLSearchParams({ page })).page).toBe(1);
    },
  );

  it.each(["77", "0", "10.5", "30x", "NaN", ""])(
    "defaults invalid size %j to 30",
    (size) => {
      expect(parseJournalUrl(new URLSearchParams({ size })).size).toBe(30);
    },
  );

  it.each([10, 30, 50] as const)("accepts size %s", (size) => {
    expect(parseJournalUrl(new URLSearchParams({ size: String(size) })).size).toBe(size);
  });

  it.each(["new", "high", "low"] as const)("accepts sort %s", (sort) => {
    expect(parseJournalUrl(new URLSearchParams({ sort })).sort).toBe(sort);
  });

  it.each(["old", "HIGH", ""])("defaults invalid sort %j to new", (sort) => {
    expect(parseJournalUrl(new URLSearchParams({ sort })).sort).toBe("new");
  });

  it.each([0, 7, 8, 9])("accepts minimum rating %s", (minRating) => {
    expect(parseJournalUrl(new URLSearchParams({ minRating: String(minRating) })).minRating).toBe(minRating);
  });

  it.each(["6", "10", "7.5", "8x", "NaN", "Infinity"])(
    "defaults invalid minimum rating %j to 0",
    (minRating) => {
      expect(parseJournalUrl(new URLSearchParams({ minRating })).minRating).toBe(0);
    },
  );

  it.each(["0", "-2", "2.5", "3x", "NaN", "Infinity", ""])(
    "defaults invalid selection %j to null",
    (sel) => {
      expect(parseJournalUrl(new URLSearchParams({ sel })).sel).toBeNull();
    },
  );

  it("keeps at most four distinct comparison ids in first-seen order", () => {
    expect(parseJournalUrl(new URLSearchParams({ cmp: "3,3,x,5,6,7,8" })).cmp).toEqual([3, 5, 6, 7]);
  });

  it("drops invalid comparison ids without truncating floats or malformed numbers", () => {
    expect(parseJournalUrl(new URLSearchParams({ cmp: ",0,-1,1.5,NaN,Infinity,2x,9,4,9,2" })).cmp)
      .toEqual([9, 4, 2]);
  });

  it.each([["1", true], ["0", false], ["true", false], ["", false]])("reads compare=%j as open %j", (compare, open) => {
    expect(parseJournalUrl(new URLSearchParams({ compare })).cv).toBe(open);
  });

  it("drops comparison ids too big for the database", () => {
    expect(parseJournalUrl(new URLSearchParams({ cmp: "99999999999999999999,2147483648,2147483647,5" })).cmp).toEqual([2147483647, 5]);
  });

  it("trims text filters and limits the trimmed query to 100 characters", () => {
    const parsed = parseJournalUrl(new URLSearchParams({
      q: `  ${"x".repeat(101)}  `,
      category: "  bourbon  ",
      flavor: "  toasted oak  ",
    }));
    expect(parsed.q).toBe("x".repeat(100));
    expect(parsed.category).toBe("bourbon");
    expect(parsed.flavor).toBe("toasted oak");
  });
});

describe("journalHref", () => {
  it("omits every default", () => {
    expect(journalHref({})).toBe("/journal");
    expect(journalHref(defaults)).toBe("/journal");
  });

  it("encodes non-default parameters in the specified order and preserves page", () => {
    const url: JournalUrl = {
      page: 3,
      size: 50,
      q: "rye & oak",
      sort: "high",
      category: "american whiskey",
      minRating: 8,
      flavor: "vanilla/caramel",
      sel: 42,
      pour: null,
      cmp: [9, 2, 17, 5],
      cv: true,
    };
    const href = journalHref(url);
    expect(href).toBe("/journal?page=3&size=50&q=rye+%26+oak&sort=high&category=american+whiskey&minRating=8&flavor=vanilla%2Fcaramel&sel=42&cmp=9%2C2%2C17%2C5&compare=1");
    expect(parseJournalUrl(new URLSearchParams(href.split("?")[1] ?? ""))).toEqual(url);
  });

  it("omits defaults when mixed with a non-default parameter", () => {
    expect(journalHref({ ...defaults, sort: "low" })).toBe("/journal?sort=low");
  });

  it("trims text filters and caps the query when building links", () => {
    expect(journalHref({ q: "   ", category: " bourbon ", flavor: " oak " }))
      .toBe("/journal?category=bourbon&flavor=oak");
    expect(journalHref({ q: ` ${"x".repeat(101)} ` })).toBe(`/journal?q=${"x".repeat(100)}`);
  });
});

describe("paramsFromRecord", () => {
  it("takes the first value of a repeated key and skips undefined", () => {
    const params = paramsFromRecord({ q: ["a", "b"], sort: "high", page: undefined, flavor: [] });
    expect(params.get("q")).toBe("a");
    expect(params.get("sort")).toBe("high");
    expect(params.has("page")).toBe(false);
    expect(params.has("flavor")).toBe(false);
  });
});

describe("pour", () => {
  it("reads a positive integer", () => {
    expect(parseJournalUrl(new URLSearchParams("pour=7")).pour).toBe(7);
  });
  it.each(["abc", "0", "-3", "1.5", ""])("reads %j as null", (pour) => {
    expect(parseJournalUrl(new URLSearchParams({ pour })).pour).toBeNull();
  });
  it("round-trips through journalHref", () => {
    expect(journalHref({ pour: 7 })).toBe("/journal?pour=7");
    const [, query] = journalHref({ pour: 7 }).split("?");
    expect(parseJournalUrl(new URLSearchParams(query)).pour).toBe(7);
  });
});
