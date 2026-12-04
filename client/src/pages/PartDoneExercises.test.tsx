import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, saveSettings, getSettings, getExercises } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => {
  localStorage.clear();
  saveSettings({ ...getSettings(), showSeparateBars: true });
});

const makeExercise = (o = {}) => ({ name: "Dips", category: "Upper", weight: 0, maxReps: 15, sets: 3, lastReps: 8, sortOrder: 0, archived: false, ...o });

async function start() {
  const user = userEvent.setup();
  const utils = render(<LiftTracker />);
  await user.click(screen.getByTestId("btn-start-session"));
  return { user, ...utils };
}

async function endAndGetSummary(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByTestId("btn-end-session"));
  await user.click(screen.getByTestId("btn-end-confirm"));
  return screen.getByTestId("summary-sheet");
}

describe("an exercise with only some of its sets logged", () => {
  it("counts in the header counter", async () => {
    const ex = createExercise(makeExercise());
    const { user } = await start();
    const card = screen.getByTestId(`exercise-card-${ex.id}`);
    await user.click(within(card).getByTestId("rep-square-set-0-8"));
    expect(screen.getByTestId("session-counter")).toHaveTextContent("1");
    await user.click(within(card).getByTestId("rep-square-set-1-8"));
    expect(screen.getByTestId("session-counter")).toHaveTextContent("1");
  });

  it("is listed in the end summary with how many sets were done", async () => {
    const ex = createExercise(makeExercise());
    const { user } = await start();
    const card = screen.getByTestId(`exercise-card-${ex.id}`);
    await user.click(within(card).getByTestId("rep-square-set-0-8"));
    await user.click(within(card).getByTestId("rep-square-set-1-7"));
    const summary = await endAndGetSummary(user);
    expect(summary).toHaveTextContent("1 exercise");
    expect(summary).toHaveTextContent("Dips");
    expect(summary).toHaveTextContent("2/3 sets");
    expect(summary).toHaveTextContent("0kg × 15");
    expect(summary).not.toHaveTextContent("down");
  });

  it("drops out of the counter when its only set is undone", async () => {
    const ex = createExercise(makeExercise());
    const { user } = await start();
    const card = screen.getByTestId(`exercise-card-${ex.id}`);
    await user.click(within(card).getByTestId("rep-square-set-0-8"));
    expect(screen.getByTestId("session-counter")).toHaveTextContent("1");
    await user.click(within(card).getByTestId("rep-square-set-0-8"));
    expect(screen.queryByTestId("session-counter")?.textContent ?? "0").toMatch(/0|^$/);
  });

  it("goes back to part-done, not missing, when a set of a complete exercise is undone", async () => {
    const ex = createExercise(makeExercise());
    const { user } = await start();
    const card = screen.getByTestId(`exercise-card-${ex.id}`);
    for (let i = 0; i < 3; i++) await user.click(within(card).getByTestId(`rep-square-set-${i}-9`));
    await user.click(within(card).getByTestId("rep-square-set-2-9"));
    expect(screen.getByTestId("session-counter")).toHaveTextContent("1");
    const summary = await endAndGetSummary(user);
    expect(summary).toHaveTextContent("2/3 sets");
  });

  it("shows complete exercises as before", async () => {
    const ex = createExercise(makeExercise());
    const { user } = await start();
    const card = screen.getByTestId(`exercise-card-${ex.id}`);
    for (let i = 0; i < 3; i++) await user.click(within(card).getByTestId(`rep-square-set-${i}-9`));
    const summary = await endAndGetSummary(user);
    expect(summary).toHaveTextContent("3 sets");
    expect(summary).not.toHaveTextContent("/3 sets");
  });

  it("is still counted and listed after the page reloads", async () => {
    const ex = createExercise(makeExercise());
    const { user, unmount } = await start();
    const card = screen.getByTestId(`exercise-card-${ex.id}`);
    await user.click(within(card).getByTestId("rep-square-set-0-8"));
    unmount();
    render(<LiftTracker />);
    expect(screen.getByTestId("session-counter")).toHaveTextContent("1");
    const summary = await endAndGetSummary(user);
    expect(summary).toHaveTextContent("1/3 sets");
    expect(getExercises()).toHaveLength(1);
  });
});
