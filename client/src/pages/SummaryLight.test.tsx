import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, saveSettings, getSettings, startSession, logSetBulk, endSession, getExercises } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => {
  localStorage.clear();
  saveSettings({ ...getSettings(), showSeparateBars: true });
});

// Last time 10 reps a set; logging 5s is a drop, so a normal session shows "down".
const makeExercise = (o = {}) => ({ name: "Lateral Raises", category: "Upper", weight: 4, maxReps: 20, sets: 3, lastReps: 10, sortOrder: 0, archived: false, ...o });

async function logDropAndEnd(opts: { exerciseLight?: boolean; sessionLight?: boolean; endAsLight?: boolean; lastWeight?: number } = {}) {
  let ex = createExercise(makeExercise());
  if (opts.lastWeight !== undefined) {
    const past = startSession();
    logSetBulk({ sessionId: past.id, exerciseId: ex.id, weight: opts.lastWeight, repsAchieved: 10, numSets: 3 });
    endSession(past.id);
    ex = getExercises()[0];
  }
  const user = userEvent.setup();
  render(<LiftTracker />);
  await user.click(screen.getByTestId("btn-start-session"));
  if (opts.sessionLight) await user.click(screen.getByTestId("toggle-light-session"));
  const card = screen.getByTestId(`exercise-card-${ex.id}`);
  if (opts.exerciseLight) await user.click(within(card).getByTestId("btn-exercise-light"));
  for (let i = 0; i < 3; i++) await user.click(within(card).getByTestId(`rep-square-set-${i}-5`));
  await user.click(screen.getByTestId("btn-end-session"));
  if (opts.endAsLight) await user.click(screen.getByTestId("checkbox-light-session"));
  await user.click(screen.getByTestId("btn-end-confirm"));
  return screen.getByTestId("summary-sheet");
}

describe("end-of-session summary for light exercises", () => {
  it("shows the down trend for a normal exercise", async () => {
    const summary = await logDropAndEnd();
    expect(within(summary).getByTestId("summary-decline")).toBeInTheDocument();
    expect(within(summary).queryByTestId("summary-light")).toBeNull();
    expect(summary).toHaveTextContent("1 down");
  });

  it("shows a feather, not the down trend, for an exercise marked light", async () => {
    const summary = await logDropAndEnd({ exerciseLight: true });
    expect(within(summary).getByTestId("summary-light")).toBeInTheDocument();
    expect(within(summary).queryByTestId("summary-decline")).toBeNull();
    expect(summary).not.toHaveTextContent("down");
    expect(summary).toHaveTextContent("1 light");
  });

  it("shows a feather when the whole session was marked light", async () => {
    const summary = await logDropAndEnd({ sessionLight: true });
    expect(within(summary).getByTestId("summary-light")).toBeInTheDocument();
    expect(within(summary).queryByTestId("summary-decline")).toBeNull();
  });

  it("shows a feather when the session is ended as light", async () => {
    const summary = await logDropAndEnd({ endAsLight: true });
    expect(within(summary).getByTestId("summary-light")).toBeInTheDocument();
    expect(within(summary).queryByTestId("summary-decline")).toBeNull();
  });

  it("shows the weight drop for a normal exercise", async () => {
    const summary = await logDropAndEnd({ lastWeight: 6 });
    expect(within(summary).getByTestId("summary-weight-decrease")).toBeInTheDocument();
  });

  it("hides the weight drop for a light exercise", async () => {
    const summary = await logDropAndEnd({ exerciseLight: true, lastWeight: 6 });
    expect(within(summary).queryByTestId("summary-weight-decrease")).toBeNull();
    expect(within(summary).queryByTestId("summary-weight-increase")).toBeNull();
  });
});
