import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, getExercises, saveSettings, getSettings } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => localStorage.clear());

function makeExercise(overrides = {}) {
  return { name: "Pull Ups", category: "Upper", weight: 0, maxReps: 12, sets: 3, lastReps: 8, sortOrder: 0, archived: false, ...overrides };
}

function renderApp() {
  return render(<LiftTracker />);
}

describe("after the page reloads mid-session (e.g. iOS discards the tab)", () => {
  it("keeps the completed count and shows completed exercises in the end summary", async () => {
    const ex = createExercise(makeExercise({ name: "Pull Ups", sets: 3, maxReps: 12, lastReps: 8 }));
    saveSettings({ ...getSettings(), showSeparateBars: true });
    const user = userEvent.setup();
    const { unmount } = renderApp();
    await user.click(screen.getByTestId("btn-start-session"));
    const card = screen.getByTestId(`exercise-card-${ex.id}`);
    for (let i = 0; i < 3; i++) await user.click(within(card).getByTestId(`rep-square-set-${i}-9`));
    expect(screen.getByTestId("session-counter")).toHaveTextContent("1");

    // Reload the page
    unmount();
    renderApp();
    expect(screen.getByTestId("session-counter")).toHaveTextContent("1");

    await user.click(screen.getByTestId("btn-end-session"));
    await user.click(screen.getByTestId("btn-end-confirm"));
    const summary = screen.getByTestId("summary-sheet");
    expect(summary).toHaveTextContent("1 exercise");
    expect(summary).toHaveTextContent("Pull Ups");
  });
});
