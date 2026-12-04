import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, getExercises, getActiveSession, getSessionSets, endSession, saveSettings, getSettings } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => {
  localStorage.clear();
  saveSettings({ ...getSettings(), showSeparateBars: true });
});

function makeExercise(overrides = {}) {
  return { name: "Pull Ups", category: "Upper", weight: 0, maxReps: 12, sets: 3, lastReps: 8, lastRepsSets: [8, 7, 8], sortOrder: 0, archived: false, ...overrides };
}

const card = (id: number) => screen.getByTestId(`exercise-card-${id}`);
const stored = (id: number) => getExercises().find((e) => e.id === id)!;

describe("undoing a set in separate bars mode", () => {
  it("puts the exercise's reps back to last session's", async () => {
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-0-3"));
    await user.click(within(card(ex.id)).getByTestId("rep-bar-undo-set-0"));
    expect(stored(ex.id).lastRepsSets).toEqual([8, 7, 8]);
    expect(stored(ex.id).lastReps).toBe(8);
  });

  it("only restores the undone set's slot", async () => {
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-0-9"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-1-3"));
    await user.click(within(card(ex.id)).getByTestId("rep-bar-undo-set-1"));
    expect(stored(ex.id).lastRepsSets).toEqual([9, 7, 8]);
    expect(stored(ex.id).lastReps).toBe(9);
  });

  it("a mistaken set that's undone doesn't carry into the next session", async () => {
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-2-2"));
    await user.click(within(card(ex.id)).getByTestId("rep-bar-undo-set-2"));
    endSession(getActiveSession()!.id);
    expect(stored(ex.id).lastRepsSets).toEqual([8, 7, 8]);
  });

  it("re-logging after an undo records last session's reps as the previous value", async () => {
    const ex = createExercise(makeExercise({ lastRepsSets: [8, 8, 8] }));
    const user = userEvent.setup();
    render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-0-3"));
    await user.click(within(card(ex.id)).getByTestId("rep-bar-undo-set-0"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-0-9"));
    expect(getSessionSets(getActiveSession()!.id).map((s) => s.prevLastReps)).toEqual([8]);
  });

  it("restores an exercise that had no per-set history to its single last reps", async () => {
    const ex = createExercise(makeExercise({ lastReps: 8, lastRepsSets: undefined }));
    const user = userEvent.setup();
    render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-0-3"));
    await user.click(within(card(ex.id)).getByTestId("rep-bar-undo-set-0"));
    expect(stored(ex.id).lastReps).toBe(8);
    expect(stored(ex.id).lastRepsSets ?? null).toBeNull();
  });
});
