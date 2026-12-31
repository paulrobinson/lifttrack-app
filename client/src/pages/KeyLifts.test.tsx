import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, getCategories, getExercises, saveSettings, DEFAULT_SETTINGS } from "@/lib/storage";
import { KEY_LIFTS_CACHE_KEY, KEY_LIFTS_URL } from "@/lib/keyLifts";
import { buildExportText } from "@/components/ImportExport";

Element.prototype.scrollIntoView = vi.fn();

const LABEL = "Key lift: do it early";
const list = (...exercises: string[]) => ({ schema: 1, exercises });
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
const notFound = { ok: false, status: 404, json: async () => ({}) } as unknown as Response;

let keyLiftsReply: () => Promise<Response>;
let fetchMock: ReturnType<typeof vi.fn>;

const cardFor = (name: string) =>
  screen.getAllByTestId("exercise-name").find((el) => el.textContent === name)!.closest(".exercise-card") as HTMLElement;
const names = () => screen.getAllByTestId("exercise-name").map((el) => el.textContent);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  keyLiftsReply = async () => ok(list(" cable  ROW ", "Not In My App"));
  // No coach notes file: the key lifts must not depend on it.
  fetchMock = vi.fn((url: string) => (url.startsWith(KEY_LIFTS_URL) ? keyLiftsReply() : Promise.resolve(notFound)));
  vi.stubGlobal("fetch", fetchMock);
  saveSettings({ ...DEFAULT_SETTINGS, showCoachNotes: true });
  const base = { category: getCategories()[0], weight: 50, maxReps: 10, sets: 3, lastReps: 8, archived: false };
  createExercise({ ...base, name: "Pull Ups", sortOrder: 0 });
  createExercise({ ...base, name: "Cable Row", sortOrder: 1 });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("key lift symbol", () => {
  it("marks only listed exercises, with a label, and leaves the order alone", async () => {
    render(<LiftTracker />);
    expect(await screen.findAllByRole("img", { name: LABEL })).toHaveLength(1);
    expect(within(cardFor("Cable Row")).getByTestId("key-lift")).toHaveAttribute("title", LABEL);
    expect(names()).toEqual(["Pull Ups", "Cable Row"]);
  });

  it("stays while the exercise is being done, once it is done, and on the progress side", async () => {
    const user = userEvent.setup();
    render(<LiftTracker />);
    await screen.findByTestId("key-lift");
    await user.click(screen.getByTestId("btn-start-session"));
    await settle();
    expect(within(cardFor("Cable Row")).getByTestId("key-lift")).toBeInTheDocument();
    await user.click(within(cardFor("Cable Row")).getByTestId("rep-square-9"));
    expect(cardFor("Cable Row")).toHaveClass("done");
    expect(within(cardFor("Cable Row")).getByTestId("key-lift")).toBeInTheDocument();
    await user.click(within(cardFor("Cable Row")).getByTestId("btn-flip"));
    expect(within(cardFor("Cable Row")).getByTestId("key-lift")).toBeInTheDocument();
  });

  it("picks up a changed list when a session starts", async () => {
    const user = userEvent.setup();
    render(<LiftTracker />);
    await screen.findByTestId("key-lift");
    keyLiftsReply = async () => ok(list("Pull Ups"));
    await user.click(screen.getByTestId("btn-start-session"));
    await waitFor(() => expect(within(cardFor("Pull Ups")).getByTestId("key-lift")).toBeInTheDocument());
    expect(within(cardFor("Cable Row")).queryByTestId("key-lift")).not.toBeInTheDocument();
  });

  it.each([
    ["missing", async () => notFound],
    ["blank", async () => ({ ok: true, status: 200, json: async () => JSON.parse("") }) as unknown as Response],
    ["an empty list", async () => ok(list())],
    ["malformed", async () => ok({ schema: 1, exercises: { "Cable Row": true } })],
    ["unreachable", async () => { throw new TypeError("Failed to fetch"); }],
  ])("shows no symbols and works as normal when the file is %s", async (_label, reply) => {
    keyLiftsReply = reply;
    const user = userEvent.setup();
    render(<LiftTracker />);
    await settle();
    expect(screen.queryByTestId("key-lift")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(cardFor("Cable Row")).getByTestId("rep-square-9"));
    expect(cardFor("Cable Row")).toHaveClass("done");
  });

  it("uses the last list when offline", async () => {
    localStorage.setItem(KEY_LIFTS_CACHE_KEY, JSON.stringify(list("Cable Row")));
    keyLiftsReply = async () => { throw new TypeError("Failed to fetch"); };
    render(<LiftTracker />);
    await settle();
    expect(within(cardFor("Cable Row")).getByTestId("key-lift")).toBeInTheDocument();
  });

  it("follows the coach notes setting: when off, nothing is fetched or shown", async () => {
    saveSettings({ ...DEFAULT_SETTINGS, showCoachNotes: false });
    localStorage.setItem(KEY_LIFTS_CACHE_KEY, JSON.stringify(list("Cable Row")));
    render(<LiftTracker />);
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("key-lift")).not.toBeInTheDocument();
  });

  it("never changes stored exercises or the export", async () => {
    const before = JSON.stringify(getExercises());
    render(<LiftTracker />);
    await screen.findByTestId("key-lift");
    expect(JSON.stringify(getExercises())).toBe(before);
    expect(buildExportText(getExercises())).not.toMatch(/key.?lift/i);
  });
});
