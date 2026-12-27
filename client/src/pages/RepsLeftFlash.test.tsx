import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, saveSettings, DEFAULT_SETTINGS } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => localStorage.clear());

async function start(showSeparateBars: boolean) {
  saveSettings({ ...DEFAULT_SETTINGS, showDifficultyRating: true, showSeparateBars });
  createExercise({ name: "Pull Ups", category: "Upper", weight: 0, maxReps: 12, sets: 2, lastReps: 8, sortOrder: 0, archived: false });
  const user = userEvent.setup();
  const view = render(<LiftTracker />);
  await user.click(screen.getByTestId("btn-start-session"));
  return { user, view, card: within(screen.getByTestId("exercise-card-1")) };
}

const flashing = () => document.querySelector(".rir-flash") !== null;

describe("reps left reminder flash", () => {
  it("flashes only once the final set is logged", async () => {
    const { user, card } = await start(true);
    expect(flashing()).toBe(false);
    await user.click(card.getByTestId("rep-square-set-0-8"));
    expect(flashing()).toBe(false);
    await user.click(card.getByTestId("rep-square-set-1-8"));
    expect(flashing()).toBe(true);
  });

  it("flashes in single-bar mode, and again after an undo", async () => {
    const { user, card } = await start(false);
    await user.click(card.getByTestId("rep-square-8"));
    expect(flashing()).toBe(true);
    await user.click(card.getByTestId("rep-bar")); // undo
    expect(flashing()).toBe(false);
    await user.click(card.getByTestId("rep-square-8"));
    expect(flashing()).toBe(true);
  });

  it("does not flash when a rating is already chosen", async () => {
    const { user, card } = await start(false);
    await user.click(card.getByTestId("rir-btn-1-2"));
    await user.click(card.getByTestId("rep-square-8"));
    expect(flashing()).toBe(false);
  });

  it("stops when a rating is picked or the animation ends", async () => {
    const { user, card } = await start(false);
    await user.click(card.getByTestId("rep-square-8"));
    await user.click(card.getByTestId("rir-btn-0"));
    expect(flashing()).toBe(false);

    await user.click(card.getByTestId("rir-btn-0")); // clear the rating
    await user.click(card.getByTestId("rep-bar")); // undo
    await user.click(card.getByTestId("rep-square-8"));
    expect(flashing()).toBe(true);
    // jsdom has no AnimationEvent, so React listens for the prefixed name there
    fireEvent(card.getByTestId("rir-btn-0"), new Event("webkitAnimationEnd", { bubbles: true }));
    expect(flashing()).toBe(false);
  });

  it("does not flash again after a reload", async () => {
    const { user, view, card } = await start(false);
    await user.click(card.getByTestId("rep-square-8"));
    view.unmount();
    render(<LiftTracker />);
    expect(flashing()).toBe(false);
  });
});
