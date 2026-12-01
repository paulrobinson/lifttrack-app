import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, getExercises } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => localStorage.clear());

function makeExercise(overrides = {}) {
  return { name: "Pull Ups", category: "Upper", weight: 0, maxReps: 12, sets: 3, lastReps: 8, sortOrder: 0, archived: false, ...overrides };
}

function renderApp() {
  return render(<LiftTracker />);
}

describe("bodyweight (0 kg) exercises", () => {
  it("can change an exercise's weight to 0", async () => {
    const ex = createExercise(makeExercise({ name: "Dips", weight: 10 }));
    const user = userEvent.setup();
    renderApp();
    await user.click(within(screen.getByTestId(`exercise-card-${ex.id}`)).getByTestId("btn-edit"));
    await user.clear(screen.getByTestId("edit-weight"));
    await user.type(screen.getByTestId("edit-weight"), "0");
    await user.click(screen.getByTestId("edit-save"));
    expect(getExercises().find((e) => e.id === ex.id)!.weight).toBe(0);
  });

  it("keeps the current weight when the field is left empty", async () => {
    const ex = createExercise(makeExercise({ name: "Dips", weight: 10 }));
    const user = userEvent.setup();
    renderApp();
    await user.click(within(screen.getByTestId(`exercise-card-${ex.id}`)).getByTestId("btn-edit"));
    await user.clear(screen.getByTestId("edit-weight"));
    await user.click(screen.getByTestId("edit-save"));
    expect(getExercises().find((e) => e.id === ex.id)!.weight).toBe(10);
  });

  it("can add a new exercise at 0 kg", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(screen.getByTestId("btn-add-exercise"));
    await user.type(screen.getByTestId("edit-name"), "Chin Ups");
    await user.type(screen.getByTestId("edit-weight"), "0");
    await user.click(screen.getByTestId("edit-save"));
    expect(getExercises().find((e) => e.name === "Chin Ups")!.weight).toBe(0);
  });
});
