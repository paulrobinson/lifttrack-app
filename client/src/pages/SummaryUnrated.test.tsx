import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, saveSettings, DEFAULT_SETTINGS } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => localStorage.clear());

const NAMES = ["Pull Ups", "Bench Press"];

/** Log every exercise, rating only those listed, then end the session. */
async function finish(opts: { rate?: string[]; log?: string[]; ratings?: boolean; partial?: boolean; clear?: boolean; reload?: boolean; light?: string[] } = {}) {
  const { rate = [], log = NAMES, ratings = true, partial = false, clear = false, reload = false, light = [] } = opts;
  saveSettings({ ...DEFAULT_SETTINGS, showDifficultyRating: ratings, showSeparateBars: partial });
  const ids = new Map(NAMES.map((name, i) => [
    name,
    createExercise({ name, category: "Upper", weight: 10, maxReps: 12, sets: 2, lastReps: 8, sortOrder: i, archived: false }).id,
  ]));
  const user = userEvent.setup();
  const view = render(<LiftTracker />);
  await user.click(screen.getByTestId("btn-start-session"));
  for (const name of log) {
    const card = within(screen.getByTestId(`exercise-card-${ids.get(name)}`));
    await user.click(card.getByTestId(partial ? "rep-square-set-0-8" : "rep-square-8"));
    if (rate.includes(name)) await user.click(card.getByTestId("rir-btn-1-2"));
    if (clear) await user.click(card.getByTestId("rir-btn-1-2"));
    if (light.includes(name)) await user.click(card.getByTestId("btn-exercise-light"));
  }
  if (reload) {
    view.unmount();
    render(<LiftTracker />);
  }
  await user.click(screen.getByTestId("btn-end-session"));
  await user.click(screen.getByTestId("btn-end-confirm"));
  return { user, summary: within(screen.getByTestId("summary-sheet")) };
}

describe("finish screen reminder for missing reps left", () => {
  it("names the exercises that were not rated", async () => {
    const { summary } = await finish({ rate: ["Pull Ups"] });
    const note = summary.getByTestId("summary-unrated");
    expect(note).toHaveTextContent("Reps left not entered for 1 of 2 exercises");
    expect(note).toHaveTextContent("Bench Press");
    expect(note).not.toHaveTextContent("Pull Ups");
  });

  it("says so when nothing was rated", async () => {
    const { summary } = await finish();
    expect(summary.getByTestId("summary-unrated")).toHaveTextContent("Reps left not entered for any exercise");
  });

  it("shows nothing when everything was rated", async () => {
    const { summary } = await finish({ rate: NAMES });
    expect(summary.queryByTestId("summary-unrated")).toBeNull();
  });

  it("shows nothing when ratings are turned off", async () => {
    const { summary } = await finish({ ratings: false });
    expect(summary.queryByTestId("summary-unrated")).toBeNull();
  });

  it("shows nothing when no exercises were logged", async () => {
    const { summary } = await finish({ log: [] });
    expect(summary.queryByTestId("summary-unrated")).toBeNull();
  });

  it("includes part-done exercises", async () => {
    const { summary } = await finish({ rate: ["Pull Ups"], partial: true });
    expect(summary.getByTestId("summary-unrated")).toHaveTextContent("Bench Press");
  });

  it("leaves out exercises done light", async () => {
    const { summary } = await finish({ light: ["Pull Ups"] });
    const note = summary.getByTestId("summary-unrated");
    expect(note).toHaveTextContent("Reps left not entered for 1 of 1 exercise");
    expect(note).toHaveTextContent("Bench Press");
    expect(note).not.toHaveTextContent("Pull Ups");
  });

  it("shows nothing when only light exercises were not rated", async () => {
    const { summary } = await finish({ rate: ["Bench Press"], light: ["Pull Ups"] });
    expect(summary.queryByTestId("summary-unrated")).toBeNull();
  });

  it("counts a rating that was picked and then cleared as missing", async () => {
    const { summary } = await finish({ rate: ["Bench Press"], log: ["Bench Press"], clear: true });
    expect(summary.getByTestId("summary-unrated")).toBeInTheDocument();
  });

  it("still knows what was rated after a reload", async () => {
    const { summary } = await finish({ rate: ["Pull Ups"], reload: true });
    const note = summary.getByTestId("summary-unrated");
    expect(note).toHaveTextContent("Bench Press");
    expect(note).not.toHaveTextContent("Pull Ups");
  });

  it("does not get in the way of closing the summary", async () => {
    const { user, summary } = await finish();
    await user.click(summary.getByTestId("summary-close"));
    expect(screen.queryByTestId("summary-sheet")).toBeNull();
  });
});
