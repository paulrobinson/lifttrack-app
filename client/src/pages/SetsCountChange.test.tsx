import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { previousTotalForSets } from "@/components/ExerciseCard";
import { createExercise, saveSettings, getSettings, updateExercise } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

function makeExercise(overrides = {}) {
  return { name: "Cable Row", category: "Upper", weight: 50, maxReps: 12, sets: 3, lastReps: 8, lastRepsSets: [8, 7, 8], sortOrder: 0, archived: false, ...overrides };
}

const card = (id: number) => screen.getByTestId(`exercise-card-${id}`);
const bars = (c: HTMLElement) => c.querySelectorAll('[data-testid^="rep-bar-set-"]').length;

beforeEach(() => {
  localStorage.clear();
  saveSettings({ ...getSettings(), showSeparateBars: true });
});

describe("changing an exercise's number of sets after it has per-set history", () => {
  it("going from 3 to 4 sets shows 4 bars and completes after 4 sets", async () => {
    const ex = createExercise(makeExercise());
    updateExercise(ex.id, { sets: 4 });
    const user = userEvent.setup();
    render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    expect(bars(card(ex.id))).toBe(4);
    for (let i = 0; i < 4; i++) await user.click(within(card(ex.id)).getByTestId(`rep-square-set-${i}-8`));
    expect(within(card(ex.id)).getByTestId("done-check")).toBeInTheDocument();
  });

  it("going from 3 to 2 sets shows 2 bars", async () => {
    const ex = createExercise(makeExercise());
    updateExercise(ex.id, { sets: 2 });
    render(<LiftTracker />);
    expect(bars(card(ex.id))).toBe(2);
  });

  it("a new 4th set doesn't count as an Up on its own", async () => {
    const ex = createExercise(makeExercise({ lastRepsSets: [8, 8, 8] }));
    updateExercise(ex.id, { sets: 4 });
    const user = userEvent.setup();
    render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    for (let i = 0; i < 4; i++) await user.click(within(card(ex.id)).getByTestId(`rep-square-set-${i}-8`));
    expect(within(card(ex.id)).queryByTestId("badge-up")).not.toBeInTheDocument();
  });
});

describe("previousTotalForSets", () => {
  it("sums last session's sets when the count is unchanged", () => {
    expect(previousTotalForSets([8, 7, 8], 8, 3)).toBe(23);
  });
  it("fills extra sets with the last reps value", () => {
    expect(previousTotalForSets([8, 7, 8], 8, 4)).toBe(31);
  });
  it("ignores sets that no longer exist", () => {
    expect(previousTotalForSets([8, 7, 8], 8, 2)).toBe(15);
  });
});
