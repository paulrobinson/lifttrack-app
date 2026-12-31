import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { KEY_LIFTS_CACHE_KEY, KEY_LIFTS_URL, fetchKeyLifts, isKeyLift, parseKeyLifts, readCachedKeyLifts } from "./keyLifts";
import { COACH_NOTES_URL } from "./coachNotes";

const file = (exercises: unknown = ["DB Press", "Cable Row"]) => ({ schema: 1, exercises });

const response = (body: unknown, status = 200) =>
  ({ ok: status < 300, status, json: async () => body }) as unknown as Response;

const fetching = (impl: () => Promise<Response>) => vi.fn(impl) as unknown as typeof fetch;

beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe("parseKeyLifts", () => {
  it("normalises names, drops bad entries and removes repeats", () => {
    expect(parseKeyLifts(file([" DB  Press ", "db press", "Cable Row", 5, null, "", "  "]))).toEqual(["db press", "cable row"]);
  });

  it("accepts an empty list", () => {
    expect(parseKeyLifts(file([]))).toEqual([]);
  });

  it.each([
    ["null", null],
    ["array", ["DB Press"]],
    ["empty object", {}],
    ["schema 2", { ...file(), schema: 2 }],
    ["no exercises", { schema: 1 }],
    ["exercises as a string", file("DB Press")],
  ])("rejects %s", (_label, input) => {
    expect(parseKeyLifts(input)).toBeNull();
  });
});

describe("isKeyLift", () => {
  it("ignores case and spacing, but needs the whole name", () => {
    const lifts = parseKeyLifts(file())!;
    expect(isKeyLift(lifts, "  cable   ROW ")).toBe(true);
    expect(isKeyLift(lifts, "Cable")).toBe(false);
    expect(isKeyLift([], "Cable Row")).toBe(false);
  });
});

describe("fetchKeyLifts", () => {
  const now = new Date("2026-11-05T09:00:00Z");
  const cacheOldList = () => localStorage.setItem(KEY_LIFTS_CACHE_KEY, JSON.stringify(file(["Hack Squat"])));

  it("reads a file beside the coach notes, past the browser cache, and keeps a copy", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(file()));
    expect(await fetchKeyLifts(fetchMock as unknown as typeof fetch, now)).toEqual(["db press", "cable row"]);
    expect(KEY_LIFTS_URL).toBe(COACH_NOTES_URL.replace("coach-notes.json", "key-lifts.json"));
    expect(fetchMock.mock.calls[0][0]).toBe(`${KEY_LIFTS_URL}?t=${Math.floor(now.getTime() / 60000)}`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: "no-store" });
    expect(readCachedKeyLifts()).toEqual(["db press", "cable row"]);
  });

  it.each([
    ["offline", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a server error", () => Promise.resolve(response("", 503))],
  ])("uses the last list when %s", async (_label, impl) => {
    expect(await fetchKeyLifts(fetching(impl), now)).toEqual([]);
    cacheOldList();
    expect(await fetchKeyLifts(fetching(impl), now)).toEqual(["hack squat"]);
    expect(readCachedKeyLifts()).toEqual(["hack squat"]);
  });

  it.each([
    ["missing", () => Promise.resolve(response("Not Found", 404))],
    ["blank or not JSON", () => Promise.resolve({ ok: true, status: 200, json: async () => JSON.parse("") } as unknown as Response)],
    ["in an unknown format", () => Promise.resolve(response({ schema: 2 }))],
    ["an empty list", () => Promise.resolve(response(file([])))],
  ])("has no key lifts, and forgets the last list, when the file is %s", async (_label, impl) => {
    cacheOldList();
    expect(await fetchKeyLifts(fetching(impl), now)).toEqual([]);
    expect(readCachedKeyLifts()).toEqual([]);
  });

  it("copes with a corrupt cache and blocked storage", async () => {
    localStorage.setItem(KEY_LIFTS_CACHE_KEY, "{not json");
    expect(readCachedKeyLifts()).toEqual([]);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(readCachedKeyLifts()).toEqual([]);
    expect(await fetchKeyLifts(fetching(() => Promise.resolve(response(file()))), now)).toEqual(["db press", "cable row"]);
  });
});
