import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => localStorage.clear());

describe("category tab row", () => {
  it("shows Retired as a labelled icon that still opens the retired exercises", async () => {
    const ex = createExercise({ name: "Old Lift", category: "Upper", weight: 10, maxReps: 10, sets: 3, lastReps: 8, sortOrder: 0, archived: true });
    const user = userEvent.setup();
    render(<LiftTracker />);
    const tab = screen.getByRole("button", { name: "Retired" });
    expect(tab.textContent).toBe("");
    expect(screen.queryByText(ex.name)).toBeNull();
    await user.click(tab);
    expect(screen.getByText(ex.name)).toBeTruthy();
  });

  it("keeps the add and Retired buttons outside the scrolling tabs", () => {
    createExercise({ name: "Old Lift", category: "Upper", weight: 10, maxReps: 10, sets: 3, lastReps: 8, sortOrder: 0, archived: true });
    render(<LiftTracker />);
    const scroller = screen.getByTestId("tab-bar");
    const actions = screen.getByTestId("tab-actions");
    expect(scroller.contains(screen.getByTestId("tab-upper"))).toBe(true);
    for (const id of ["btn-add-category", "tab-retired"]) {
      expect(scroller.contains(screen.getByTestId(id))).toBe(false);
      expect(actions.contains(screen.getByTestId(id))).toBe(true);
    }
  });
});
