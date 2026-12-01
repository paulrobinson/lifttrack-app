import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, getActiveSession, getSessionSets, logSet, startSession, saveSettings, getSettings } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => {
  localStorage.clear();
  saveSettings({ ...getSettings(), showSeparateBars: true });
});

function makeExercise(overrides = {}) {
  return { name: "Pull Ups", category: "Upper", weight: 0, maxReps: 12, sets: 3, lastReps: 8, sortOrder: 0, archived: false, ...overrides };
}

const card = (id: number) => screen.getByTestId(`exercise-card-${id}`);
const filledBars = (c: HTMLElement) =>
  [0, 1, 2].filter((i) => within(c).queryByTestId(`rep-bar-undo-set-${i}`) !== null);

describe("sets logged out of order", () => {
  it("records which bar each set was logged on", async () => {
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-2-9"));
    expect(getSessionSets(getActiveSession()!.id)[0].setIndex).toBe(2);
  });

  it("stay on their own bars after the card remounts", async () => {
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    const { unmount } = render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-2-9"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-0-10"));

    unmount();
    render(<LiftTracker />);
    expect(filledBars(card(ex.id))).toEqual([0, 2]);
    expect(within(card(ex.id)).getByTestId("rep-square-set-2-9")).toHaveClass("filled");
    expect(within(card(ex.id)).getByTestId("rep-square-set-1-1")).not.toHaveClass("filled");
  });

  it("undo after a remount removes the set from the bar that was tapped", async () => {
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    const { unmount } = render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-1-9"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-0-11"));

    unmount();
    render(<LiftTracker />);
    await user.click(within(card(ex.id)).getByTestId("rep-bar-undo-set-1"));
    expect(getSessionSets(getActiveSession()!.id).map((s) => s.repsAchieved)).toEqual([11]);
  });

  it("older sets without a recorded bar still fill bars in the order logged", () => {
    const ex = createExercise(makeExercise());
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 0, repsAchieved: 9 });
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 0, repsAchieved: 10 });
    render(<LiftTracker />);
    expect(filledBars(card(ex.id))).toEqual([0, 1]);
  });
});
