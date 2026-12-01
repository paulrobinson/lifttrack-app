import { describe, it, expect, beforeEach } from "vitest";
import { createExercise, endSession, getExerciseHistory, getExercises, logSet, replaceExercises, startSession, updateExercise } from "./storage";

const makeExercise = (o = {}) => ({ name: "Cable Row", category: "Back", weight: 52, maxReps: 12, sets: 3, lastReps: 11, sortOrder: 0, archived: false, ...o });

beforeEach(() => localStorage.clear());

describe("replacing the exercise list with an import", () => {
  it("keeps the history of exercises that are in the import", () => {
    const ex = createExercise(makeExercise());
    const s = startSession();
    logSet({ sessionId: s.id, exerciseId: ex.id, weight: 52, repsAchieved: 12 });
    endSession(s.id);

    replaceExercises([makeExercise({ weight: 55 })]);
    const [imported] = getExercises();
    expect(imported.id).toBe(ex.id);
    expect(imported.weight).toBe(55);
    expect(getExerciseHistory(imported.id)).toHaveLength(1);
  });

  it("matches names and groups ignoring case and spaces", () => {
    const ex = createExercise(makeExercise());
    replaceExercises([makeExercise({ name: " cable row ", category: "back" })]);
    expect(getExercises()[0].id).toBe(ex.id);
  });

  it("gives new exercises new ids and drops ones not in the import", () => {
    const kept = createExercise(makeExercise());
    createExercise(makeExercise({ name: "Old One", sortOrder: 1 }));
    replaceExercises([makeExercise(), makeExercise({ name: "Brand New", sortOrder: 1 })]);
    const names = getExercises().map((e) => e.name);
    expect(names).toEqual(["Cable Row", "Brand New"]);
    const fresh = getExercises().find((e) => e.name === "Brand New")!;
    expect(fresh.id).not.toBe(kept.id);
  });

  it("the same exercise name in a different group is a different exercise", () => {
    const ex = createExercise(makeExercise());
    replaceExercises([makeExercise({ category: "Upper" })]);
    expect(getExercises()[0].id).not.toBe(ex.id);
  });

  it("keeps the favourite star of a matched exercise", () => {
    const ex = createExercise(makeExercise());
    updateExercise(ex.id, { isFavourite: true });
    replaceExercises([makeExercise()]);
    expect(getExercises()[0].isFavourite).toBe(true);
  });

  it("doesn't reuse one id twice if the import lists an exercise twice", () => {
    createExercise(makeExercise());
    replaceExercises([makeExercise(), makeExercise({ sortOrder: 1 })]);
    const ids = getExercises().map((e) => e.id);
    expect(new Set(ids).size).toBe(2);
  });
});
