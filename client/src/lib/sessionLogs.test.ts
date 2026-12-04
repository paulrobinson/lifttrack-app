import { describe, it, expect, beforeEach } from "vitest";
import { rebuildSetLogs } from "./sessionLogs";
import { createExercise, startSession, endSession, logSet, logSetBulk, updateExercise } from "./storage";

function makeExercise(overrides = {}) {
  return { name: "Bench Press", category: "Chest", weight: 60, maxReps: 12, sets: 3, lastReps: 8, sortOrder: 0, archived: false, ...overrides };
}

beforeEach(() => localStorage.clear());

describe("rebuildSetLogs", () => {
  it("returns nothing for a session with no sets", () => {
    const session = startSession();
    expect(rebuildSetLogs(session.id, true)).toEqual([]);
  });

  it("lists part-done exercises with how many sets were logged, and no trend", () => {
    const done = createExercise(makeExercise({ name: "Done" }));
    const partial = createExercise(makeExercise({ name: "Partial" }));
    const session = startSession();
    [10, 9, 8].forEach((reps, i) => logSet({ sessionId: session.id, exerciseId: done.id, weight: 60, repsAchieved: reps, setIndex: i }));
    logSet({ sessionId: session.id, exerciseId: partial.id, weight: 60, repsAchieved: 10, setIndex: 0 });

    const logs = rebuildSetLogs(session.id, true);
    expect(logs.map((l) => l.exerciseName)).toEqual(["Done", "Partial"]);
    expect(logs[0]).toMatchObject({ repsAchieved: 27, weight: 60, sets: 3 });
    expect(logs[0].setsDone).toBeUndefined();
    expect(logs[1]).toMatchObject({ repsAchieved: 10, sets: 3, setsDone: 1, isUp: false, isDecline: false });
  });

  it("uses the per-set reps in single bar mode", () => {
    const ex = createExercise(makeExercise());
    const session = startSession();
    logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 60, repsAchieved: 9, numSets: 3 });
    expect(rebuildSetLogs(session.id, false)[0].repsAchieved).toBe(9);
  });

  it("takes the up/down outcome from the exercise and compares weight with last session", () => {
    const ex = createExercise(makeExercise());
    const first = startSession();
    logSetBulk({ sessionId: first.id, exerciseId: ex.id, weight: 60, repsAchieved: 8, numSets: 3 });
    endSession(first.id);
    const second = startSession();
    logSetBulk({ sessionId: second.id, exerciseId: ex.id, weight: 62.5, repsAchieved: 9, numSets: 3 });
    updateExercise(ex.id, { lastTrend: "up" });

    const [log] = rebuildSetLogs(second.id, false);
    expect(log).toMatchObject({ isUp: true, isDecline: false, weightVsLastSession: 2.5 });
  });

  it("skips sets for exercises that no longer exist", () => {
    const ex = createExercise(makeExercise());
    const session = startSession();
    logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 60, repsAchieved: 9, numSets: 3 });
    localStorage.setItem("lt_exercises", "[]");
    expect(rebuildSetLogs(session.id, false)).toEqual([]);
  });
});
