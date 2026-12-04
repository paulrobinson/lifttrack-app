import { describe, it, expect } from "vitest";
import { parseImportText } from "@/components/ImportExport";
import { buildExportText } from "./exerciseListExport";
import type { Exercise } from "./storage";

function makeExercise(overrides: Partial<Exercise> = {}): Exercise {
  return { id: 1, name: "Cable Row", category: "Back", weight: 52, maxReps: 12, sets: 3, lastReps: 11, sortOrder: 0, archived: false, ...overrides };
}

describe("exporting the exercise list and importing it back", () => {
  it("works for an exercise that has never been done", () => {
    const result = parseImportText(buildExportText([makeExercise({ name: "Hip Thrust", lastReps: null })]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.exercises[0]).toMatchObject({ name: "Hip Thrust", lastReps: null, sets: 3 });
  });

  it("works for a list mixing done and never-done exercises", () => {
    const text = buildExportText([
      makeExercise({ id: 1, name: "Cable Row", lastReps: 11, lastRepsSets: [12, 11, 11] }),
      makeExercise({ id: 2, name: "Hip Thrust", lastReps: null, sortOrder: 1 }),
    ]);
    const result = parseImportText(text);
    expect(result.ok && result.exercises.map((e) => e.lastReps)).toEqual([12, null]);
  });

  it.each(["–", "—", "-", "?"])("accepts %s as 'not done yet'", (dash) => {
    const result = parseImportText(`Back\n———\nExercise : Row\nMax reps : 12\nWeight : 20\nSets : 3\nReps : ${dash}\n`);
    expect(result.ok && result.exercises[0].lastReps).toBe(null);
  });

  it("still rejects reps that aren't numbers", () => {
    const result = parseImportText(`Back\n———\nExercise : Row\nMax reps : 12\nWeight : 20\nSets : 3\nReps : lots\n`);
    expect(result.ok).toBe(false);
  });
});
