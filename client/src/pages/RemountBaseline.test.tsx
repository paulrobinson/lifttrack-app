import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, getExercises, saveSettings, getSettings } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => localStorage.clear());

function makeExercise(overrides = {}) {
  return { name: "Pull Ups", category: "Upper", weight: 0, maxReps: 12, sets: 3, lastReps: 8, lastRepsSets: [8, 7, 8], sortOrder: 0, archived: false, ...overrides };
}

const card = (id: number) => screen.getByTestId(`exercise-card-${id}`);

/** Rep counts on a set's bar that carry the blue "last time" marker. */
function lastTimeMarkers(c: HTMLElement, set: number): number[] {
  return Array.from(c.querySelectorAll(`[data-testid^="rep-square-set-${set}-"]`))
    .filter((sq) => sq.querySelector(".rep-ref-marker"))
    .map((sq) => Number(sq.getAttribute("data-testid")!.split("-").pop()));
}

describe("last session's numbers after the card remounts mid-session", () => {
  it("the 'last time' marker shows last session's reps, not today's", async () => {
    saveSettings({ ...getSettings(), showSeparateBars: true });
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    const { unmount } = render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-1-10"));

    unmount();
    render(<LiftTracker />);
    await user.click(within(card(ex.id)).getByTestId("rep-bar-undo-set-1"));
    expect(lastTimeMarkers(card(ex.id), 1)).toEqual([7]);
  });

  it("finishing again compares with last session (Up badge)", async () => {
    saveSettings({ ...getSettings(), showSeparateBars: true });
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    const { unmount } = render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    for (let i = 0; i < 3; i++) await user.click(within(card(ex.id)).getByTestId(`rep-square-set-${i}-9`));

    unmount();
    render(<LiftTracker />);
    await user.click(within(card(ex.id)).getByTestId("rep-bar-undo-set-2"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-2-9"));
    expect(within(card(ex.id)).getByTestId("badge-up")).toBeInTheDocument();
  });

  it("undoing in single bar mode puts back last session's per-set reps", async () => {
    saveSettings({ ...getSettings(), showSeparateBars: false });
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    const { unmount } = render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-9"));

    unmount();
    render(<LiftTracker />);
    await user.click(within(card(ex.id)).getByTestId("rep-bar"));
    const stored = getExercises().find((e) => e.id === ex.id)!;
    expect(stored.lastRepsSets).toEqual([8, 7, 8]);
    expect(stored.lastReps).toBe(8);
  });

  it("before anything is logged, the marker shows last session's reps", () => {
    saveSettings({ ...getSettings(), showSeparateBars: true });
    const ex = createExercise(makeExercise());
    render(<LiftTracker />);
    expect(lastTimeMarkers(card(ex.id), 1)).toEqual([7]);
  });
});
