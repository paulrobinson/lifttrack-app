import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, getActiveSession, getSessionSets, saveSettings, getSettings } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => {
  localStorage.clear();
  saveSettings({ ...getSettings(), showSeparateBars: true });
});

function makeExercise(overrides = {}) {
  return { name: "Pull Ups", category: "Upper", weight: 0, maxReps: 12, sets: 3, lastReps: 8, sortOrder: 0, archived: false, ...overrides };
}

const card = (id: number) => screen.getByTestId(`exercise-card-${id}`);

describe("a part-logged exercise after the card remounts (tab switch or reload)", () => {
  it("still shows the unlogged set as not done", async () => {
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    const { unmount } = render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-0-9"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-1-9"));

    unmount();
    render(<LiftTracker />);
    expect(within(card(ex.id)).getByTestId("rep-square-set-2-9")).not.toHaveClass("filled");
    expect(within(card(ex.id)).queryByTestId("done-check")).not.toBeInTheDocument();
  });

  it("lets the last set be logged, completing the exercise", async () => {
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    const { unmount } = render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-0-9"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-1-9"));

    unmount();
    render(<LiftTracker />);
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-2-10"));
    expect(getSessionSets(getActiveSession()!.id).map((s) => s.repsAchieved)).toEqual([9, 9, 10]);
    expect(within(card(ex.id)).getByTestId("done-check")).toBeInTheDocument();
  });

  it("switching tabs and back keeps a part-logged exercise part-logged", async () => {
    const ex = createExercise(makeExercise());
    createExercise(makeExercise({ name: "Squat", category: "Lower" }));
    const user = userEvent.setup();
    render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(within(card(ex.id)).getByTestId("rep-square-set-0-9"));
    await user.click(screen.getByRole("button", { name: "Lower" }));
    await user.click(screen.getByRole("button", { name: "Upper" }));
    expect(within(card(ex.id)).getByTestId("rep-square-set-1-9")).not.toHaveClass("filled");
    expect(within(card(ex.id)).getByTestId("rep-square-set-2-9")).not.toHaveClass("filled");
  });

  it("switching to a single bar and back still converts a fully logged exercise", async () => {
    const ex = createExercise(makeExercise());
    const user = userEvent.setup();
    render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    for (let i = 0; i < 3; i++) await user.click(within(card(ex.id)).getByTestId(`rep-square-set-${i}-9`));
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByTestId("toggle-separate-bars"));
    expect(within(card(ex.id)).getByTestId("rep-square-9")).toHaveClass("filled");
  });
});
