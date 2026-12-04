import { describe, it, expect, beforeEach } from "vitest";
import { createExercise, getExercises, getSessionSets, logSet, startSession, undoSessionSet } from "./storage";

const makeExercise = (o = {}) => ({ name: "Row", category: "Back", weight: 50, maxReps: 12, sets: 3, lastReps: 10, lastRepsSets: [10, 10, 9], sortOrder: 0, archived: false, ...o });
const stored = (id: number) => getExercises().find((e) => e.id === id)!;

beforeEach(() => localStorage.clear());

describe("undoSessionSet", () => {
  it("removes the set", () => {
    const ex = createExercise(makeExercise());
    const s = startSession();
    const set = logSet({ sessionId: s.id, exerciseId: ex.id, weight: 50, repsAchieved: 11, setIndex: 0 });
    undoSessionSet(set.id, 0);
    expect(getSessionSets(s.id)).toEqual([]);
  });

  it("falls back to prevLastReps for sessions without a snapshot", () => {
    const ex = createExercise(makeExercise());
    const s = startSession();
    const raw = JSON.parse(localStorage.getItem("lt_sessions")!);
    localStorage.setItem("lt_sessions", JSON.stringify(raw.map(({ progressSnapshot: _p, ...rest }: { progressSnapshot?: unknown }) => rest)));
    const set = logSet({ sessionId: s.id, exerciseId: ex.id, weight: 50, repsAchieved: 4, setIndex: 2 });
    undoSessionSet(set.id, 2);
    expect(stored(ex.id).lastReps).toBe(10);
    expect(stored(ex.id).lastRepsSets).toEqual([10, 10, 10]);
  });

  it("does nothing for an unknown set", () => {
    const ex = createExercise(makeExercise());
    startSession();
    undoSessionSet(12345, 0);
    expect(stored(ex.id).lastRepsSets).toEqual([10, 10, 9]);
  });
});
