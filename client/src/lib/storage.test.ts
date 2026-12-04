import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  initStorage,
  seedPreviewData,
  replaceExercises,
  mergeExercises,
  getExercises,
  createExercise,
  updateExercise,
  deleteExercise,
  saveExercisesOrder,
  getSessions,
  getActiveSession,
  startSession,
  endSession,
  getSessionSets,
  getAllSessionSets,
  logSet,
  logSetBulk,
  undoSet,
  archiveSession,
  unarchiveSession,
  deleteArchivedSession,
  getCategories,
  saveCategories,
  addCategory,
  deleteCategory,
  syncCategoriesFromExercises,
  getDaysSinceLastDone,
  getLastSessionWeight,
  getExerciseHistory,
  getLastSessionRir,
  setExerciseRir,
  setSessionDeload,
  sessionEndTime,
  FORGOTTEN_SESSION_GAP_MS,
  setExerciseLight,
  isExerciseLight,
  DEFAULT_CATEGORIES,
  type Exercise,
} from "./storage";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeExercise(overrides: Partial<Omit<Exercise, "id">> = {}): Omit<Exercise, "id"> {
  return {
    name: "Test Curl",
    category: "Upper",
    weight: 20,
    maxReps: 12,
    sets: 3,
    lastReps: 8,
    sortOrder: 0,
    archived: false,
    ...overrides,
  };
}

// ─── initStorage ──────────────────────────────────────────────────────────────

describe("initStorage", () => {
  it("seeds 4 default exercises on first call", () => {
    initStorage();
    const exercises = getExercises();
    expect(exercises.length).toBe(4);
  });

  it("does not overwrite existing exercises when called again", () => {
    initStorage();
    const first = getExercises();
    createExercise(makeExercise({ name: "Extra" }));
    initStorage(); // second call — should be a no-op
    const second = getExercises();
    expect(second.length).toBe(first.length + 1);
  });
});

// ─── initStorage production safety ───────────────────────────────────────────
//
// These tests prove two independent guarantees:
//   1. Production builds never create sessions/sets (VITE_STORAGE_PREFIX absent).
//   2. Existing user data is never overwritten regardless of build type.

describe("initStorage production safety", () => {
  it("never creates sessions or sets in a production build", () => {
    // VITE_STORAGE_PREFIX is not set in the test environment — exercises are
    // seeded via buildSeeds(), sessions and sets must remain empty.
    initStorage();
    expect(getSessions()).toHaveLength(0);
    expect(getAllSessionSets()).toHaveLength(0);
  });

  it("does not overwrite existing user exercises, sessions, or sets on repeat calls", () => {
    initStorage();
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: getExercises()[0].id, weight: 20, repsAchieved: 8 });
    endSession(session.id);

    const exerciseCount = getExercises().length;
    const sessionCount  = getSessions().length;
    const setCount      = getAllSessionSets().length;

    initStorage(); // should be a no-op

    expect(getExercises()).toHaveLength(exerciseCount);
    expect(getSessions()).toHaveLength(sessionCount);
    expect(getAllSessionSets()).toHaveLength(setCount);
  });
});

// ─── initStorage preview behavior ────────────────────────────────────────────
//
// Verifies that setting VITE_STORAGE_PREFIX triggers preview seeding and that
// the existing-data guard still protects users even in preview mode.

describe("initStorage preview behavior", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("seeds exercises, sessions, and sets when VITE_STORAGE_PREFIX is set", () => {
    vi.stubEnv("VITE_STORAGE_PREFIX", "preview_pr99_");
    initStorage();
    expect(getExercises()).toHaveLength(6);
    expect(getSessions().length).toBeGreaterThan(0);
    expect(getAllSessionSets().length).toBeGreaterThan(0);
  });

  it("does not overwrite existing data even when VITE_STORAGE_PREFIX is set", () => {
    createExercise(makeExercise({ name: "My Exercise" }));
    vi.stubEnv("VITE_STORAGE_PREFIX", "preview_pr99_");
    initStorage();
    // Existing exercise survives; preview seed was blocked by the existing-data guard
    expect(getExercises()).toHaveLength(1);
    expect(getExercises()[0].name).toBe("My Exercise");
    expect(getSessions()).toHaveLength(0);
  });
});

// ─── seedPreviewData ──────────────────────────────────────────────────────────

describe("seedPreviewData", () => {
  it("creates 6 sample exercises", () => {
    seedPreviewData();
    expect(getExercises()).toHaveLength(6);
  });

  it("creates 12 completed sessions with no active session", () => {
    seedPreviewData();
    const sessions = getSessions();
    expect(sessions).toHaveLength(12);
    expect(sessions.every((s) => s.endedAt !== null)).toBe(true);
  });

  it("creates session sets for all sessions", () => {
    seedPreviewData();
    const sets = getAllSessionSets();
    expect(sets.length).toBeGreaterThan(0);
    // 11 sessions × 9 sets + 1 session × 6 sets = 105
    expect(sets).toHaveLength(105);
  });

  it("sets correct categories", () => {
    seedPreviewData();
    expect(getCategories()).toEqual(["Upper", "Lower"]);
  });

  it("is a no-op when exercises already exist", () => {
    createExercise(makeExercise({ name: "Existing" }));
    seedPreviewData();
    expect(getExercises()).toHaveLength(1);
    expect(getSessions()).toHaveLength(0);
  });

  it("leaves no active session after seeding", () => {
    seedPreviewData();
    expect(getActiveSession()).toBeNull();
  });

  it("exercises have lastReps and lastRepsSets reflecting the most recent session", () => {
    seedPreviewData();
    const exercises = getExercises();
    expect(exercises.every((e) => e.lastReps !== null)).toBe(true);
    expect(exercises.every((e) => Array.isArray(e.lastRepsSets))).toBe(true);
  });

  it("produces exercise history for each exercise", () => {
    seedPreviewData();
    const exercises = getExercises();
    for (const ex of exercises) {
      expect(getExerciseHistory(ex.id).length).toBeGreaterThan(0);
    }
  });
});

// ─── Exercise CRUD ────────────────────────────────────────────────────────────

describe("createExercise", () => {
  it("returns the created exercise with an auto-assigned id", () => {
    const ex = createExercise(makeExercise());
    expect(ex.id).toBeDefined();
    expect(typeof ex.id).toBe("number");
    expect(ex.name).toBe("Test Curl");
  });

  it("persists the exercise so getExercises includes it", () => {
    const ex = createExercise(makeExercise());
    const all = getExercises();
    expect(all.find((e) => e.id === ex.id)).toBeDefined();
  });

  it("assigns unique ids to multiple exercises", () => {
    const a = createExercise(makeExercise({ name: "A" }));
    const b = createExercise(makeExercise({ name: "B" }));
    expect(a.id).not.toBe(b.id);
  });
});

describe("getExercises", () => {
  it("returns an empty array when storage is clear", () => {
    expect(getExercises()).toEqual([]);
  });

  it("returns all created exercises", () => {
    createExercise(makeExercise({ name: "A" }));
    createExercise(makeExercise({ name: "B" }));
    expect(getExercises().length).toBe(2);
  });
});

describe("updateExercise", () => {
  it("updates only the specified fields", () => {
    const ex = createExercise(makeExercise());
    const updated = updateExercise(ex.id, { name: "Updated", weight: 30 });
    expect(updated.name).toBe("Updated");
    expect(updated.weight).toBe(30);
    expect(updated.maxReps).toBe(ex.maxReps); // unchanged
  });

  it("persists the change to localStorage", () => {
    const ex = createExercise(makeExercise());
    updateExercise(ex.id, { weight: 50 });
    const found = getExercises().find((e) => e.id === ex.id);
    expect(found?.weight).toBe(50);
  });
});

describe("deleteExercise", () => {
  it("removes an archived exercise", () => {
    const ex = createExercise(makeExercise({ archived: true }));
    deleteExercise(ex.id);
    expect(getExercises().find((e) => e.id === ex.id)).toBeUndefined();
  });

  it("throws when trying to delete a non-archived exercise", () => {
    const ex = createExercise(makeExercise({ archived: false }));
    expect(() => deleteExercise(ex.id)).toThrow();
  });
});

// ─── Archive ──────────────────────────────────────────────────────────────────

describe("archive / unarchive (via updateExercise)", () => {
  it("archives an exercise", () => {
    const ex = createExercise(makeExercise({ archived: false }));
    updateExercise(ex.id, { archived: true });
    const found = getExercises().find((e) => e.id === ex.id);
    expect(found?.archived).toBe(true);
  });

  it("unarchives an exercise", () => {
    const ex = createExercise(makeExercise({ archived: true }));
    updateExercise(ex.id, { archived: false });
    const found = getExercises().find((e) => e.id === ex.id);
    expect(found?.archived).toBe(false);
  });
});

// ─── replaceExercises ─────────────────────────────────────────────────────────

describe("replaceExercises", () => {
  it("replaces all exercises with the provided array and assigns new ids", () => {
    createExercise(makeExercise({ name: "Old" }));
    replaceExercises([makeExercise({ name: "New A" }), makeExercise({ name: "New B" })]);
    const exercises = getExercises();
    expect(exercises.length).toBe(2);
    expect(exercises[0].name).toBe("New A");
    expect(exercises[0].id).toBeDefined();
  });
});

// ─── Sessions ─────────────────────────────────────────────────────────────────

describe("startSession / getSessions / getActiveSession", () => {
  it("startSession creates a session with endedAt null", () => {
    const session = startSession();
    expect(session.endedAt).toBeNull();
    expect(session.startedAt).toBeTruthy();
  });

  it("getActiveSession returns the open session", () => {
    const session = startSession();
    expect(getActiveSession()?.id).toBe(session.id);
  });

  it("getActiveSession returns null when no session is active", () => {
    expect(getActiveSession()).toBeNull();
  });

  it("getSessions includes all created sessions", () => {
    startSession();
    startSession();
    expect(getSessions().length).toBe(2);
  });
});

describe("endSession", () => {
  it("sets endedAt to an ISO timestamp", () => {
    const session = startSession();
    const ended = endSession(session.id);
    expect(ended.endedAt).toBeTruthy();
    expect(() => new Date(ended.endedAt!)).not.toThrow();
  });

  it("getActiveSession returns null after ending the session", () => {
    const session = startSession();
    endSession(session.id);
    expect(getActiveSession()).toBeNull();
  });

  it("preserves previousWeight when weight was changed in the session being ended", () => {
    const ex = createExercise(makeExercise({ weight: 30 }));
    const session = startSession();
    // weight was changed in this session
    updateExercise(ex.id, { previousWeight: 28, weightChangedInSession: session.id });
    endSession(session.id);
    const stored = getExercises().find((e) => e.id === ex.id);
    expect(stored?.previousWeight).toBe(28);
    expect(stored?.weightChangedInSession).toBe(session.id);
  });

  it("clears previousWeight when weight was changed in a prior session", () => {
    const ex = createExercise(makeExercise({ weight: 30 }));
    // weight was changed in a different session (id 99)
    updateExercise(ex.id, { previousWeight: 28, weightChangedInSession: 99 });
    const session = startSession();
    endSession(session.id);
    const stored = getExercises().find((e) => e.id === ex.id);
    expect(stored?.previousWeight).toBeNull();
    expect(stored?.weightChangedInSession).toBeNull();
  });

  it("does not alter exercises without previousWeight on session end", () => {
    const ex = createExercise(makeExercise({ weight: 30 }));
    const session = startSession();
    endSession(session.id);
    const stored = getExercises().find((e) => e.id === ex.id);
    expect(stored?.previousWeight).toBeUndefined();
  });
});

// ─── logSet ───────────────────────────────────────────────────────────────────

describe("logSet", () => {
  it("creates a SessionSet record with correct fields", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ lastReps: 8 }));
    const set = logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 9 });
    expect(set.sessionId).toBe(session.id);
    expect(set.exerciseId).toBe(ex.id);
    expect(set.repsAchieved).toBe(9);
    expect(set.weight).toBe(20);
  });

  it("updates exercise.lastReps to the logged value", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ lastReps: 8 }));
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    const updated = getExercises().find((e) => e.id === ex.id);
    expect(updated?.lastReps).toBe(10);
  });

  it("snapshots prevLastReps before mutating", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ lastReps: 7 }));
    const set = logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 11 });
    expect(set.prevLastReps).toBe(7);
  });

  it("getSessionSets returns the logged set for the correct session", () => {
    const session = startSession();
    const ex = createExercise(makeExercise());
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 8 });
    const sets = getSessionSets(session.id);
    expect(sets.length).toBe(1);
    expect(sets[0].exerciseId).toBe(ex.id);
  });

  it("getSessionSets does not return sets from other sessions", () => {
    const s1 = startSession();
    const s2 = startSession();
    const ex = createExercise(makeExercise());
    logSet({ sessionId: s1.id, exerciseId: ex.id, weight: 20, repsAchieved: 8 });
    expect(getSessionSets(s2.id).length).toBe(0);
  });
});

// ─── logSet with setIndex ─────────────────────────────────────────────────────

describe("logSet with setIndex", () => {
  it("updates lastRepsSets[setIndex] to repsAchieved", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 3, lastReps: 8 }));
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 9, setIndex: 1 });
    const updated = getExercises().find((e) => e.id === ex.id);
    expect(updated?.lastRepsSets?.[1]).toBe(9);
  });

  it("does not modify other indices of lastRepsSets", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 3, lastReps: 8, lastRepsSets: [8, 8, 8] }));
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 10, setIndex: 2 });
    const updated = getExercises().find((e) => e.id === ex.id);
    expect(updated?.lastRepsSets?.[0]).toBe(8);
    expect(updated?.lastRepsSets?.[1]).toBe(8);
    expect(updated?.lastRepsSets?.[2]).toBe(10);
  });

  it("seeds unlogged positions from exercise.lastReps when no prior lastRepsSets exists", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 3, lastReps: 8 }));
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 9, setIndex: 0 });
    const updated = getExercises().find((e) => e.id === ex.id);
    // Unlogged positions get the pre-session lastReps value (8), not null,
    // so the reference bar in single mode always has valid data to min() over.
    expect(updated?.lastRepsSets).toEqual([9, 8, 8]);
  });

  it("still updates exercise.lastReps when setIndex is provided", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 3, lastReps: 8 }));
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 11, setIndex: 0 });
    const updated = getExercises().find((e) => e.id === ex.id);
    expect(updated?.lastReps).toBe(11);
  });

  it("does not set lastRepsSets when setIndex is omitted", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 3, lastReps: 8 }));
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    const updated = getExercises().find((e) => e.id === ex.id);
    expect(updated?.lastRepsSets).toBeUndefined();
  });

  it("does not set lastRepsSets for a single-set exercise", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 1, lastReps: 8 }));
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 10, setIndex: 0 });
    const updated = getExercises().find((e) => e.id === ex.id);
    expect(updated?.lastRepsSets).toBeUndefined();
  });
});

// ─── logSetBulk ───────────────────────────────────────────────────────────────

describe("logSetBulk", () => {
  it("creates N SessionSet records", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 3, lastReps: 8 }));
    const sets = logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 9, numSets: 3 });
    expect(sets).toHaveLength(3);
    expect(getSessionSets(session.id)).toHaveLength(3);
  });

  it("each created record has the correct repsAchieved and weight", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 3, lastReps: 8 }));
    const sets = logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 25, repsAchieved: 7, numSets: 3 });
    expect(sets.every((s) => s.repsAchieved === 7)).toBe(true);
    expect(sets.every((s) => s.weight === 25)).toBe(true);
  });

  it("snapshots prevLastReps from exercise.lastReps before the call", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 3, lastReps: 5 }));
    const sets = logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 8, numSets: 3 });
    expect(sets.every((s) => s.prevLastReps === 5)).toBe(true);
  });

  it("updates exercise.lastReps to repsAchieved", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 3, lastReps: 5 }));
    logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 9, numSets: 3 });
    const updated = getExercises().find((e) => e.id === ex.id);
    expect(updated?.lastReps).toBe(9);
  });

  it("updates exercise.lastRepsSets to an array of N identical values", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 3, lastReps: 5 }));
    logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 9, numSets: 3 });
    const updated = getExercises().find((e) => e.id === ex.id);
    expect(updated?.lastRepsSets).toEqual([9, 9, 9]);
  });

  it("does not set lastRepsSets when numSets is 1", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 1, lastReps: 5 }));
    logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 9, numSets: 1 });
    const updated = getExercises().find((e) => e.id === ex.id);
    expect(updated?.lastRepsSets).toBeUndefined();
  });

  it("returns an empty array when numSets is 0", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ sets: 3, lastReps: 5 }));
    const sets = logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 9, numSets: 0 });
    expect(sets).toHaveLength(0);
    expect(getSessionSets(session.id)).toHaveLength(0);
  });
});

// ─── undoSet ──────────────────────────────────────────────────────────────────

describe("undoSet", () => {
  it("removes the most recent set for the exercise", () => {
    const session = startSession();
    const ex = createExercise(makeExercise());
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 8 });
    undoSet(session.id, ex.id);
    expect(getSessionSets(session.id).length).toBe(0);
  });

  it("restores exercise.lastReps to its pre-set value", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ lastReps: 7 }));
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 12 });
    undoSet(session.id, ex.id);
    const restored = getExercises().find((e) => e.id === ex.id);
    expect(restored?.lastReps).toBe(7);
  });

  it("only removes the most recent set when multiple sets exist", () => {
    const session = startSession();
    const ex = createExercise(makeExercise({ lastReps: 5 }));
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 6 });
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 8 });
    undoSet(session.id, ex.id);
    expect(getSessionSets(session.id).length).toBe(1);
    expect(getSessionSets(session.id)[0].repsAchieved).toBe(6);
  });

  it("no-ops gracefully when no sets exist for the exercise", () => {
    const session = startSession();
    const ex = createExercise(makeExercise());
    expect(() => undoSet(session.id, ex.id)).not.toThrow();
  });
});

// ─── saveExercisesOrder ───────────────────────────────────────────────────────

describe("saveExercisesOrder", () => {
  it("assigns sortOrder values matching the position in the given id array", () => {
    const a = createExercise(makeExercise({ name: "A", sortOrder: 0 }));
    const b = createExercise(makeExercise({ name: "B", sortOrder: 1 }));
    const c = createExercise(makeExercise({ name: "C", sortOrder: 2 }));

    saveExercisesOrder([c.id, a.id, b.id]); // reverse C to front

    const all = getExercises();
    expect(all.find((e) => e.id === c.id)?.sortOrder).toBe(0);
    expect(all.find((e) => e.id === a.id)?.sortOrder).toBe(1);
    expect(all.find((e) => e.id === b.id)?.sortOrder).toBe(2);
  });

  it("persists the new sortOrder values to localStorage", () => {
    const a = createExercise(makeExercise({ name: "A", sortOrder: 0 }));
    const b = createExercise(makeExercise({ name: "B", sortOrder: 1 }));

    saveExercisesOrder([b.id, a.id]);

    const all = getExercises();
    expect(all.find((e) => e.id === b.id)?.sortOrder).toBe(0);
    expect(all.find((e) => e.id === a.id)?.sortOrder).toBe(1);
  });

  it("does not modify exercises whose id is absent from the array", () => {
    const a = createExercise(makeExercise({ name: "A", sortOrder: 0 }));
    const b = createExercise(makeExercise({ name: "B", sortOrder: 1 }));
    const c = createExercise(makeExercise({ name: "C", sortOrder: 99 }));

    saveExercisesOrder([a.id, b.id]); // c intentionally omitted

    expect(getExercises().find((e) => e.id === c.id)?.sortOrder).toBe(99);
  });

  it("a single-element array sets that exercise's sortOrder to 0", () => {
    const a = createExercise(makeExercise({ name: "A", sortOrder: 5 }));

    saveExercisesOrder([a.id]);

    expect(getExercises().find((e) => e.id === a.id)?.sortOrder).toBe(0);
  });
});

// ─── Categories ───────────────────────────────────────────────────────────────

describe("getCategories", () => {
  it("returns the default categories before initStorage is called", () => {
    const cats = getCategories();
    expect(cats).toEqual(DEFAULT_CATEGORIES);
  });

  it("returns the default categories after initStorage seeds them", () => {
    initStorage();
    const cats = getCategories();
    expect(cats).toEqual(DEFAULT_CATEGORIES);
  });

  it("does not overwrite saved categories on second initStorage call", () => {
    initStorage();
    addCategory("Cardio");
    initStorage(); // second call should be a no-op for categories
    const cats = getCategories();
    expect(cats).toContain("Cardio");
  });
});

describe("saveCategories", () => {
  it("persists a custom list and getCategories returns it", () => {
    saveCategories(["Yoga", "Pilates"]);
    expect(getCategories()).toEqual(["Yoga", "Pilates"]);
  });
});

describe("addCategory", () => {
  it("appends a new category and returns the updated list", () => {
    initStorage();
    const updated = addCategory("Cardio");
    expect(updated).toContain("Cardio");
    expect(getCategories()).toContain("Cardio");
  });

  it("does not add a duplicate (case-insensitive)", () => {
    initStorage();
    addCategory("Cardio");
    const result = addCategory("cardio");
    const count = result.filter((c) => c.toLowerCase() === "cardio").length;
    expect(count).toBe(1);
  });

  it("ignores whitespace-only names", () => {
    initStorage();
    const before = getCategories().length;
    addCategory("   ");
    expect(getCategories().length).toBe(before);
  });

  it("trims leading/trailing whitespace from the name", () => {
    initStorage();
    addCategory("  Stretching  ");
    expect(getCategories()).toContain("Stretching");
  });
});

describe("syncCategoriesFromExercises", () => {
  it("adds category names from exercises that are not already stored", () => {
    initStorage();
    syncCategoriesFromExercises([{ category: "Mobility" }]);
    expect(getCategories()).toContain("Mobility");
  });

  it("does not create duplicates for existing categories", () => {
    initStorage();
    const before = getCategories().length;
    syncCategoriesFromExercises([{ category: "Upper" }]);
    expect(getCategories().length).toBe(before);
  });
});

describe("deleteCategory", () => {
  it("removes the category from the stored list", () => {
    saveCategories(["Push", "Pull", "Legs"]);
    deleteCategory("Pull");
    expect(getCategories()).toEqual(["Push", "Legs"]);
  });

  it("returns the updated category list", () => {
    saveCategories(["Push", "Pull"]);
    const result = deleteCategory("Push");
    expect(result).toEqual(["Pull"]);
  });

  it("throws when the category has active exercises", () => {
    initStorage();
    addCategory("Cardio");
    createExercise(makeExercise({ category: "Cardio" }));
    expect(() => deleteCategory("Cardio")).toThrow();
    expect(getCategories()).toContain("Cardio");
  });

  it("allows deletion when exercises in that category are all archived", () => {
    initStorage();
    addCategory("Temp");
    const ex = createExercise(makeExercise({ category: "Temp" }));
    updateExercise(ex.id, { archived: true });
    expect(() => deleteCategory("Temp")).not.toThrow();
    expect(getCategories()).not.toContain("Temp");
  });

  it("is a no-op when the category does not exist", () => {
    saveCategories(["Push", "Pull"]);
    deleteCategory("Nonexistent");
    expect(getCategories()).toEqual(["Push", "Pull"]);
  });
});

describe("getAllSessionSets", () => {
  it("returns an empty array when no sets have been logged", () => {
    expect(getAllSessionSets()).toEqual([]);
  });

  it("returns sets from multiple sessions", () => {
    const ex1 = createExercise(makeExercise({ name: "Squat" }));
    const ex2 = createExercise(makeExercise({ name: "Press" }));
    const s1 = startSession();
    logSet({ sessionId: s1.id, exerciseId: ex1.id, weight: 60, repsAchieved: 8 });
    endSession(s1.id);
    const s2 = startSession();
    logSet({ sessionId: s2.id, exerciseId: ex2.id, weight: 40, repsAchieved: 10 });
    endSession(s2.id);
    const all = getAllSessionSets();
    expect(all.some((s) => s.sessionId === s1.id)).toBe(true);
    expect(all.some((s) => s.sessionId === s2.id)).toBe(true);
    expect(all).toHaveLength(2);
  });
});

describe("archiveSession / unarchiveSession", () => {
  it("marks a session as archived", () => {
    const session = startSession();
    endSession(session.id);
    archiveSession(session.id);
    const stored = getSessions().find((s) => s.id === session.id);
    expect(stored?.archived).toBe(true);
  });

  it("unarchive sets archived back to false", () => {
    const session = startSession();
    endSession(session.id);
    archiveSession(session.id);
    unarchiveSession(session.id);
    const stored = getSessions().find((s) => s.id === session.id);
    expect(stored?.archived).toBe(false);
  });

  it("leaves other sessions untouched", () => {
    const s1 = startSession();
    endSession(s1.id);
    const s2 = startSession();
    endSession(s2.id);
    archiveSession(s1.id);
    const s2Stored = getSessions().find((s) => s.id === s2.id);
    expect(s2Stored?.archived).toBeFalsy();
  });
});

describe("deleteArchivedSession", () => {
  it("removes the session record", () => {
    const session = startSession();
    endSession(session.id);
    archiveSession(session.id);
    deleteArchivedSession(session.id);
    expect(getSessions().find((s) => s.id === session.id)).toBeUndefined();
  });

  it("removes the session's sets", () => {
    const ex = createExercise(makeExercise());
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    endSession(session.id);
    archiveSession(session.id);
    deleteArchivedSession(session.id);
    expect(getAllSessionSets().filter((s) => s.sessionId === session.id)).toHaveLength(0);
  });

  it("does not remove sets from other sessions", () => {
    const ex = createExercise(makeExercise());
    const s1 = startSession();
    logSet({ sessionId: s1.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    endSession(s1.id);
    archiveSession(s1.id);
    const s2 = startSession();
    logSet({ sessionId: s2.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    endSession(s2.id);
    deleteArchivedSession(s1.id);
    expect(getAllSessionSets().filter((s) => s.sessionId === s2.id)).toHaveLength(1);
  });

  it("does not alter exercise lastReps", () => {
    const ex = createExercise(makeExercise({ lastReps: 8 }));
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 12 });
    endSession(session.id);
    archiveSession(session.id);
    deleteArchivedSession(session.id);
    const stored = getExercises().find((e) => e.id === ex.id);
    expect(stored?.lastReps).toBe(12);
  });
});

describe("replaceExercises syncs categories", () => {
  it("adds any new category names found in the imported exercises", () => {
    initStorage();
    replaceExercises([
      makeExercise({ category: "Aquatics" }),
    ]);
    expect(getCategories()).toContain("Aquatics");
  });

  it("does not duplicate existing categories", () => {
    initStorage();
    replaceExercises([makeExercise({ category: "Upper" })]);
    const count = getCategories().filter((c) => c === "Upper").length;
    expect(count).toBe(1);
  });
});

describe("getDaysSinceLastDone", () => {
  it("returns null when the exercise has never been logged", () => {
    const ex = createExercise(makeExercise());
    expect(getDaysSinceLastDone(ex.id, null)).toBeNull();
  });

  it("returns null when only the current session has logged this exercise", () => {
    const ex = createExercise(makeExercise());
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    expect(getDaysSinceLastDone(ex.id, session.id)).toBeNull();
  });

  it("returns 0 when the exercise was done today in a previous session", () => {
    const ex = createExercise(makeExercise());
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    endSession(session.id);

    const currentSession = startSession();
    expect(getDaysSinceLastDone(ex.id, currentSession.id)).toBe(0);
  });

  it("calculates days since the most recent previous session", () => {
    const ex = createExercise(makeExercise());

    // Create an old session
    const oldSession = startSession();
    logSet({ sessionId: oldSession.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    endSession(oldSession.id);

    // Manually set the old session to 7 days ago
    const sessions = getSessions();
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    sessions.find((s) => s.id === oldSession.id)!.startedAt = sevenDaysAgo.toISOString();
    localStorage.setItem("lt_sessions", JSON.stringify(sessions));

    const currentSession = startSession();
    expect(getDaysSinceLastDone(ex.id, currentSession.id)).toBe(7);
  });

  it("ignores the current session when calculating days since last done", () => {
    const ex = createExercise(makeExercise());

    // Create an old session
    const oldSession = startSession();
    logSet({ sessionId: oldSession.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    endSession(oldSession.id);

    // Set old session to 5 days ago
    const sessions = getSessions();
    const fiveDaysAgo = new Date();
    fiveDaysAgo.setDate(fiveDaysAgo.getDate() - 5);
    sessions.find((s) => s.id === oldSession.id)!.startedAt = fiveDaysAgo.toISOString();
    localStorage.setItem("lt_sessions", JSON.stringify(sessions));

    // Current session with logged exercise should be ignored
    const currentSession = startSession();
    logSet({ sessionId: currentSession.id, exerciseId: ex.id, weight: 20, repsAchieved: 12 });

    expect(getDaysSinceLastDone(ex.id, currentSession.id)).toBe(5);
  });

  it("returns days from most recent session when multiple past sessions exist", () => {
    const ex = createExercise(makeExercise());

    // Create multiple past sessions
    const session1 = startSession();
    logSet({ sessionId: session1.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    endSession(session1.id);

    const session2 = startSession();
    logSet({ sessionId: session2.id, exerciseId: ex.id, weight: 20, repsAchieved: 11 });
    endSession(session2.id);

    // Set session1 to 10 days ago and session2 to 3 days ago
    const sessions = getSessions();
    const tenDaysAgo = new Date();
    tenDaysAgo.setDate(tenDaysAgo.getDate() - 10);
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

    sessions.find((s) => s.id === session1.id)!.startedAt = tenDaysAgo.toISOString();
    sessions.find((s) => s.id === session2.id)!.startedAt = threeDaysAgo.toISOString();
    localStorage.setItem("lt_sessions", JSON.stringify(sessions));

    const currentSession = startSession();
    // Should return 3 (from the most recent session2, not 10 from session1)
    expect(getDaysSinceLastDone(ex.id, currentSession.id)).toBe(3);
  });
});

// ─── isFavourite ──────────────────────────────────────────────────────────────

describe("isFavourite field", () => {
  it("is not set (undefined) by default when creating an exercise", () => {
    const ex = createExercise(makeExercise());
    expect(ex.isFavourite).toBeUndefined();
  });

  it("can be set to true via updateExercise and persists in storage", () => {
    const ex = createExercise(makeExercise());
    updateExercise(ex.id, { isFavourite: true });
    const stored = getExercises().find((e) => e.id === ex.id);
    expect(stored?.isFavourite).toBe(true);
  });

  it("can be toggled back to false via updateExercise", () => {
    const ex = createExercise(makeExercise());
    updateExercise(ex.id, { isFavourite: true });
    updateExercise(ex.id, { isFavourite: false });
    const stored = getExercises().find((e) => e.id === ex.id);
    expect(stored?.isFavourite).toBe(false);
  });

  it("setting isFavourite does not alter other exercise fields", () => {
    const ex = createExercise(makeExercise({ name: "Curl", weight: 20, sets: 3 }));
    updateExercise(ex.id, { isFavourite: true });
    const stored = getExercises().find((e) => e.id === ex.id)!;
    expect(stored.name).toBe("Curl");
    expect(stored.weight).toBe(20);
    expect(stored.sets).toBe(3);
  });

  it("replaceExercises produces exercises without isFavourite set", () => {
    // Favourite an existing exercise, then replace the whole list
    const ex = createExercise(makeExercise());
    updateExercise(ex.id, { isFavourite: true });
    replaceExercises([makeExercise({ name: "Fresh" })]);
    const all = getExercises();
    expect(all).toHaveLength(1);
    expect(all[0].isFavourite).toBeFalsy();
  });
});

// ─── getExerciseHistory ───────────────────────────────────────────────────────

describe("getExerciseHistory", () => {
  it("returns an empty array when no sessions have been logged for the exercise", () => {
    const ex = createExercise(makeExercise());
    expect(getExerciseHistory(ex.id)).toEqual([]);
  });

  it("returns an empty array when the only session is still active (not ended)", () => {
    const ex = createExercise(makeExercise());
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 8 });
    // do NOT call endSession — session is still active
    expect(getExerciseHistory(ex.id)).toHaveLength(0);
  });

  it("returns one entry per ended session that included the exercise", () => {
    const ex = createExercise(makeExercise());
    const s1 = startSession();
    logSet({ sessionId: s1.id, exerciseId: ex.id, weight: 20, repsAchieved: 8 });
    endSession(s1.id);
    const s2 = startSession();
    logSet({ sessionId: s2.id, exerciseId: ex.id, weight: 20, repsAchieved: 9 });
    endSession(s2.id);
    const history = getExerciseHistory(ex.id);
    expect(history).toHaveLength(2);
  });

  it("does not include sessions where a different exercise was logged", () => {
    const ex1 = createExercise(makeExercise({ name: "Squat" }));
    const ex2 = createExercise(makeExercise({ name: "Press" }));
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex2.id, weight: 40, repsAchieved: 10 });
    endSession(session.id);
    expect(getExerciseHistory(ex1.id)).toHaveLength(0);
  });

  it("sorts entries in chronological order (oldest first)", () => {
    const ex = createExercise(makeExercise());
    const s1 = startSession();
    logSet({ sessionId: s1.id, exerciseId: ex.id, weight: 20, repsAchieved: 8 });
    endSession(s1.id);
    const s2 = startSession();
    logSet({ sessionId: s2.id, exerciseId: ex.id, weight: 22.5, repsAchieved: 7 });
    endSession(s2.id);

    // Backdate s2 to be older than s1 so we can verify ordering is by date, not insertion order
    const sessions = getSessions();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    sessions.find((s) => s.id === s2.id)!.startedAt = yesterday.toISOString();
    localStorage.setItem("lt_sessions", JSON.stringify(sessions));

    const history = getExerciseHistory(ex.id);
    expect(history[0].sessionId).toBe(s2.id); // older session first
    expect(history[1].sessionId).toBe(s1.id);
  });

  it("captures the weight used in the session", () => {
    const ex = createExercise(makeExercise({ weight: 20 }));
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 25, repsAchieved: 8 });
    endSession(session.id);
    const history = getExerciseHistory(ex.id);
    expect(history[0].weight).toBe(25);
  });

  it("captures repsPerSet as an array of reps achieved per logged set", () => {
    const ex = createExercise(makeExercise({ sets: 3 }));
    const session = startSession();
    logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 9, numSets: 3 });
    endSession(session.id);
    const history = getExerciseHistory(ex.id);
    expect(history[0].repsPerSet).toHaveLength(3);
    expect(history[0].repsPerSet.every((r) => r === 9)).toBe(true);
  });

  it("computes totalReps as the sum of repsPerSet", () => {
    const ex = createExercise(makeExercise({ sets: 3 }));
    const session = startSession();
    logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 9, numSets: 3 });
    endSession(session.id);
    const history = getExerciseHistory(ex.id);
    expect(history[0].totalReps).toBe(27);
  });

  it("computes avgReps as totalReps divided by the number of sets", () => {
    const ex = createExercise(makeExercise({ sets: 3 }));
    const session = startSession();
    logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 9, numSets: 3 });
    endSession(session.id);
    const history = getExerciseHistory(ex.id);
    expect(history[0].avgReps).toBe(9);
  });
});

// ─── mergeExercises ───────────────────────────────────────────────────────────

describe("mergeExercises", () => {
  it("appends new exercises to the existing list", () => {
    createExercise(makeExercise({ name: "Pull Ups", category: "Upper", sortOrder: 0 }));
    mergeExercises([makeExercise({ name: "Squat", category: "Lower", sortOrder: 0 })]);
    const all = getExercises();
    expect(all).toHaveLength(2);
    expect(all.some((e) => e.name === "Pull Ups")).toBe(true);
    expect(all.some((e) => e.name === "Squat")).toBe(true);
  });

  it("skips exercises that already exist (same name + category, case-insensitive)", () => {
    createExercise(makeExercise({ name: "Pull Ups", category: "Upper", sortOrder: 0 }));
    mergeExercises([makeExercise({ name: "pull ups", category: "upper", sortOrder: 0 })]);
    expect(getExercises()).toHaveLength(1);
  });

  it("adds exercises with a different name even in the same category", () => {
    createExercise(makeExercise({ name: "Pull Ups", category: "Upper", sortOrder: 0 }));
    mergeExercises([makeExercise({ name: "Bench Press", category: "Upper", sortOrder: 0 })]);
    expect(getExercises()).toHaveLength(2);
  });

  it("adds exercises with the same name but a different category", () => {
    createExercise(makeExercise({ name: "Curl", category: "Upper", sortOrder: 0 }));
    mergeExercises([makeExercise({ name: "Curl", category: "Lower", sortOrder: 0 })]);
    expect(getExercises()).toHaveLength(2);
  });

  it("assigns sortOrder values higher than all existing exercises", () => {
    createExercise(makeExercise({ name: "Pull Ups", category: "Upper", sortOrder: 5 }));
    mergeExercises([
      makeExercise({ name: "Squat", category: "Lower", sortOrder: 0 }),
      makeExercise({ name: "Lunge", category: "Lower", sortOrder: 1 }),
    ]);
    const added = getExercises().filter((e) => e.name !== "Pull Ups");
    expect(added.every((e) => e.sortOrder > 5)).toBe(true);
  });

  it("syncs new categories from the merged exercises", () => {
    createExercise(makeExercise({ name: "Pull Ups", category: "Upper", sortOrder: 0 }));
    mergeExercises([makeExercise({ name: "Squat", category: "Aquatics", sortOrder: 0 })]);
    expect(getCategories()).toContain("Aquatics");
  });

  it("does not duplicate categories that already exist", () => {
    createExercise(makeExercise({ name: "Pull Ups", category: "Upper", sortOrder: 0 }));
    mergeExercises([makeExercise({ name: "Bench Press", category: "Upper", sortOrder: 0 })]);
    const cats = getCategories().filter((c) => c === "Upper");
    expect(cats).toHaveLength(1);
  });

  it("works correctly when existing list is empty", () => {
    mergeExercises([makeExercise({ name: "Squat", category: "Lower", sortOrder: 0 })]);
    expect(getExercises()).toHaveLength(1);
    expect(getExercises()[0].name).toBe("Squat");
  });

  it("handles a mix of new and duplicate exercises, only adding new ones", () => {
    createExercise(makeExercise({ name: "Pull Ups", category: "Upper", sortOrder: 0 }));
    mergeExercises([
      makeExercise({ name: "Pull Ups", category: "Upper", sortOrder: 0 }),
      makeExercise({ name: "Bench Press", category: "Upper", sortOrder: 1 }),
    ]);
    const all = getExercises();
    expect(all).toHaveLength(2);
    expect(all.filter((e) => e.name === "Pull Ups")).toHaveLength(1);
    expect(all.filter((e) => e.name === "Bench Press")).toHaveLength(1);
  });
});

// ─── getLastSessionWeight ─────────────────────────────────────────────────────

describe("getLastSessionWeight", () => {
  it("returns null when the exercise has no history", () => {
    const ex = createExercise(makeExercise({ weight: 50 }));
    expect(getLastSessionWeight(ex.id, null)).toBeNull();
  });

  it("returns null when the only session with sets is the current active session", () => {
    const ex = createExercise(makeExercise({ weight: 50 }));
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 50, repsAchieved: 8 });
    expect(getLastSessionWeight(ex.id, session.id)).toBeNull();
  });

  it("returns the weight from the most recent completed session", () => {
    const ex = createExercise(makeExercise({ weight: 55 }));

    const s1 = startSession();
    logSet({ sessionId: s1.id, exerciseId: ex.id, weight: 40, repsAchieved: 8 });
    endSession(s1.id);

    const s2 = startSession();
    logSet({ sessionId: s2.id, exerciseId: ex.id, weight: 45, repsAchieved: 8 });
    endSession(s2.id);

    expect(getLastSessionWeight(ex.id, null)).toBe(45);
  });

  it("excludes the current active session when finding the last weight", () => {
    const ex = createExercise(makeExercise({ weight: 60 }));

    const s1 = startSession();
    logSet({ sessionId: s1.id, exerciseId: ex.id, weight: 50, repsAchieved: 8 });
    endSession(s1.id);

    const s2 = startSession();
    logSet({ sessionId: s2.id, exerciseId: ex.id, weight: 60, repsAchieved: 8 });

    expect(getLastSessionWeight(ex.id, s2.id)).toBe(50);
  });

  it("returns null when the exercise was only done in the current session", () => {
    const ex = createExercise(makeExercise({ weight: 60 }));
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 60, repsAchieved: 8 });
    expect(getLastSessionWeight(ex.id, session.id)).toBeNull();
  });

  it("ignores other exercises when computing the last weight", () => {
    const ex1 = createExercise(makeExercise({ name: "Curl", weight: 20 }));
    const ex2 = createExercise(makeExercise({ name: "Press", weight: 40 }));

    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex1.id, weight: 20, repsAchieved: 8 });
    logSet({ sessionId: session.id, exerciseId: ex2.id, weight: 40, repsAchieved: 8 });
    endSession(session.id);

    expect(getLastSessionWeight(ex1.id, null)).toBe(20);
    expect(getLastSessionWeight(ex2.id, null)).toBe(40);
  });
});

// ─── Difficulty rating (reps in reserve) ──────────────────────────────────────

describe("difficulty rating storage", () => {
  it("is disabled by default in settings", async () => {
    const { getSettings } = await import("./storage");
    expect(getSettings().showDifficultyRating).toBe(false);
  });

  it("logSet and logSetBulk store the rating when given", () => {
    const ex = createExercise(makeExercise());
    const s = startSession();
    const one = logSet({ sessionId: s.id, exerciseId: ex.id, weight: 20, repsAchieved: 8, setIndex: 0, rir: "0" });
    expect(one.rir).toBe("0");
    const bulk = logSetBulk({ sessionId: s.id, exerciseId: ex.id, weight: 20, repsAchieved: 8, numSets: 2, rir: "3+" });
    expect(bulk.map((b) => b.rir)).toEqual(["3+", "3+"]);
  });

  it("omits the rating field when not given", () => {
    const ex = createExercise(makeExercise());
    const s = startSession();
    const set = logSet({ sessionId: s.id, exerciseId: ex.id, weight: 20, repsAchieved: 8 });
    expect("rir" in set).toBe(false);
  });

  it("setExerciseRir updates every set of that exercise in the session only", async () => {
    const { setExerciseRir, getExerciseRir } = await import("./storage");
    const a = createExercise(makeExercise({ name: "A" }));
    const b = createExercise(makeExercise({ name: "B" }));
    const s1 = startSession();
    logSetBulk({ sessionId: s1.id, exerciseId: a.id, weight: 20, repsAchieved: 8, numSets: 3 });
    logSetBulk({ sessionId: s1.id, exerciseId: b.id, weight: 20, repsAchieved: 8, numSets: 3 });

    setExerciseRir(s1.id, a.id, "1-2");
    const sets = getSessionSets(s1.id);
    expect(sets.filter((x) => x.exerciseId === a.id).every((x) => x.rir === "1-2")).toBe(true);
    expect(sets.filter((x) => x.exerciseId === b.id).every((x) => x.rir === undefined)).toBe(true);
    expect(getExerciseRir(s1.id, a.id)).toBe("1-2");
    expect(getExerciseRir(s1.id, b.id)).toBeNull();

    setExerciseRir(s1.id, a.id, null);
    expect(getSessionSets(s1.id).every((x) => !("rir" in x))).toBe(true);
    expect(getExerciseRir(s1.id, a.id)).toBeNull();
  });

  it("getLastSessionRir returns the rating from the most recent completed session only", async () => {
    const { getLastSessionRir } = await import("./storage");
    const ex = createExercise(makeExercise());
    expect(getLastSessionRir(ex.id, null)).toBeNull();

    const s1 = startSession();
    logSetBulk({ sessionId: s1.id, exerciseId: ex.id, weight: 20, repsAchieved: 8, numSets: 2, rir: "0" });
    endSession(s1.id);
    const s2 = startSession();
    logSetBulk({ sessionId: s2.id, exerciseId: ex.id, weight: 20, repsAchieved: 8, numSets: 2, rir: "3+" });
    endSession(s2.id);
    expect(getLastSessionRir(ex.id, null)).toBe("3+");

    // The current (active) session is excluded
    const s3 = startSession();
    logSetBulk({ sessionId: s3.id, exerciseId: ex.id, weight: 20, repsAchieved: 8, numSets: 2, rir: "1-2" });
    expect(getLastSessionRir(ex.id, s3.id)).toBe("3+");
    endSession(s3.id);

    // An unrated latest session means no previous rating
    const s4 = startSession();
    logSetBulk({ sessionId: s4.id, exerciseId: ex.id, weight: 20, repsAchieved: 8, numSets: 2 });
    endSession(s4.id);
    expect(getLastSessionRir(ex.id, null)).toBeNull();
  });
});

// ─── Light (deload) sessions ──────────────────────────────────────────────────

describe("light (deload) sessions", () => {
  it("startSession snapshots each exercise's progression state", () => {
    const ex = createExercise(makeExercise({ weight: 30, lastReps: 9, lastRepsSets: [9, 9, 8], lastTrend: "up" }));
    const session = startSession();
    const snap = getActiveSession()!.progressSnapshot!.find((p) => p.id === ex.id)!;
    expect(session.progressSnapshot).toBeDefined();
    expect(snap).toMatchObject({ weight: 30, lastReps: 9, lastRepsSets: [9, 9, 8], lastTrend: "up" });
  });

  it("ending a normal session updates progression and drops the snapshot", () => {
    const ex = createExercise(makeExercise({ lastReps: 8 }));
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    const ended = endSession(session.id);
    expect(getExercises().find((e) => e.id === ex.id)!.lastReps).toBe(10);
    expect(ended.deload).toBeUndefined();
    expect(getSessions().find((s) => s.id === session.id)!.progressSnapshot).toBeUndefined();
  });

  it("ending as light restores reps, per-set reps, trend and weight to their pre-session values", () => {
    const ex = createExercise(makeExercise({ weight: 30, lastReps: 9, lastRepsSets: [9, 9, 8], lastTrend: "up" }));
    const session = startSession();
    // Lighter weight and fewer reps than usual, logged per set
    updateExercise(ex.id, { weight: 20, previousWeight: 30, weightChangedInSession: session.id });
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 6, setIndex: 0 });
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 6, setIndex: 1 });
    updateExercise(ex.id, { lastTrend: "down" });

    const ended = endSession(session.id, { deload: true });

    const stored = getExercises().find((e) => e.id === ex.id)!;
    expect(stored.weight).toBe(30);
    expect(stored.lastReps).toBe(9);
    expect(stored.lastRepsSets).toEqual([9, 9, 8]);
    expect(stored.lastTrend).toBe("up");
    expect(stored.previousWeight).toBeNull();
    expect(ended.deload).toBe(true);
    expect(getSessions().find((s) => s.id === session.id)!.progressSnapshot).toBeUndefined();
  });

  it("keeps the sets of a light session (it still counts as a session)", () => {
    const ex = createExercise(makeExercise());
    const session = startSession();
    logSetBulk({ sessionId: session.id, exerciseId: ex.id, weight: 15, repsAchieved: 8, numSets: 3 });
    endSession(session.id, { deload: true });
    expect(getSessionSets(session.id)).toHaveLength(3);
  });

  it("leaves exercises not used in the light session untouched", () => {
    const used = createExercise(makeExercise({ name: "Used", lastReps: 8 }));
    const unused = createExercise(makeExercise({ name: "Unused", lastReps: 8 }));
    const session = startSession();
    // Changed outside the session's sets (e.g. edited in the exercise sheet)
    updateExercise(unused.id, { weight: 25 });
    logSet({ sessionId: session.id, exerciseId: used.id, weight: 20, repsAchieved: 5 });
    endSession(session.id, { deload: true });
    expect(getExercises().find((e) => e.id === unused.id)!.weight).toBe(25);
    expect(getExercises().find((e) => e.id === used.id)!.lastReps).toBe(8);
  });

  it("falls back to the first set's prevLastReps for a session started before snapshots existed", () => {
    const ex = createExercise(makeExercise({ lastReps: 9 }));
    const session = startSession();
    // Simulate an old active session with no snapshot
    const raw = JSON.parse(localStorage.getItem("lt_sessions")!);
    localStorage.setItem("lt_sessions", JSON.stringify(raw.map((s: { id: number }) => {
      const { progressSnapshot: _p, ...rest } = s as { id: number; progressSnapshot?: unknown };
      return rest;
    })));
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 5 });
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 4 });
    endSession(session.id, { deload: true });
    expect(getExercises().find((e) => e.id === ex.id)!.lastReps).toBe(9);
  });

  it("getExerciseHistory flags light sessions", () => {
    const ex = createExercise(makeExercise());
    const normal = startSession();
    logSet({ sessionId: normal.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    endSession(normal.id);
    const light = startSession();
    logSet({ sessionId: light.id, exerciseId: ex.id, weight: 15, repsAchieved: 6 });
    endSession(light.id, { deload: true });

    const history = getExerciseHistory(ex.id);
    expect(history).toHaveLength(2);
    expect(history.find((h) => h.sessionId === normal.id)!.deload).toBeUndefined();
    expect(history.find((h) => h.sessionId === light.id)!.deload).toBe(true);
  });

  it("getLastSessionWeight and getLastSessionRir skip light sessions", () => {
    const ex = createExercise(makeExercise());
    const normal = startSession();
    logSet({ sessionId: normal.id, exerciseId: ex.id, weight: 30, repsAchieved: 10 });
    setExerciseRir(normal.id, ex.id, "1-2");
    endSession(normal.id);
    const light = startSession();
    logSet({ sessionId: light.id, exerciseId: ex.id, weight: 15, repsAchieved: 6 });
    setExerciseRir(light.id, ex.id, "3+");
    endSession(light.id, { deload: true });

    expect(getLastSessionWeight(ex.id, null)).toBe(30);
    expect(getLastSessionRir(ex.id, null)).toBe("1-2");
  });

  it("the next normal session compares against the session before the light one", () => {
    const ex = createExercise(makeExercise({ lastReps: 8 }));
    const normal = startSession();
    logSet({ sessionId: normal.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    endSession(normal.id);
    const light = startSession();
    logSet({ sessionId: light.id, exerciseId: ex.id, weight: 20, repsAchieved: 5 });
    endSession(light.id, { deload: true });
    const next = startSession();
    const set = logSet({ sessionId: next.id, exerciseId: ex.id, weight: 20, repsAchieved: 11 });
    expect(set.prevLastReps).toBe(10);
  });
});

describe("marking a session light while it's active", () => {
  it("setSessionDeload sets and clears the flag on the active session", () => {
    const session = startSession();
    expect(setSessionDeload(session.id, true)!.deload).toBe(true);
    expect(getActiveSession()!.deload).toBe(true);
    expect("deload" in setSessionDeload(session.id, false)!).toBe(false);
  });

  it("a session marked light during the session ends as light without the end option", () => {
    const ex = createExercise(makeExercise({ lastReps: 9 }));
    const session = startSession();
    setSessionDeload(session.id, true);
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 10, repsAchieved: 4 });
    const ended = endSession(session.id);
    expect(ended.deload).toBe(true);
    expect(getExercises().find((e) => e.id === ex.id)!.lastReps).toBe(9);
  });

  it("an explicit deload: false at the end overrides the in-session flag", () => {
    const ex = createExercise(makeExercise({ lastReps: 9 }));
    const session = startSession();
    setSessionDeload(session.id, true);
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 11 });
    const ended = endSession(session.id, { deload: false });
    expect(ended.deload).toBeUndefined();
    expect(getExercises().find((e) => e.id === ex.id)!.lastReps).toBe(11);
  });
});

describe("light exercises within a normal session", () => {
  it("setExerciseLight adds and removes an exercise on the active session", () => {
    const session = startSession();
    expect(setExerciseLight(session.id, 5, true)!.lightExerciseIds).toEqual([5]);
    expect(setExerciseLight(session.id, 7, true)!.lightExerciseIds).toEqual([5, 7]);
    expect(setExerciseLight(session.id, 5, false)!.lightExerciseIds).toEqual([7]);
    expect("lightExerciseIds" in setExerciseLight(session.id, 7, false)!).toBe(false);
  });

  it("isExerciseLight is true for light exercises and for every exercise in a light session", () => {
    expect(isExerciseLight({ lightExerciseIds: [3] }, 3)).toBe(true);
    expect(isExerciseLight({ lightExerciseIds: [3] }, 4)).toBe(false);
    expect(isExerciseLight({ deload: true }, 4)).toBe(true);
    expect(isExerciseLight(null, 4)).toBe(false);
  });

  it("only the light exercise is put back when the session ends", () => {
    const light = createExercise(makeExercise({ name: "Light one", lastReps: 9 }));
    const normal = createExercise(makeExercise({ name: "Normal one", lastReps: 9 }));
    const session = startSession();
    setExerciseLight(session.id, light.id, true);
    logSet({ sessionId: session.id, exerciseId: light.id, weight: 10, repsAchieved: 5 });
    logSet({ sessionId: session.id, exerciseId: normal.id, weight: 20, repsAchieved: 11 });
    const ended = endSession(session.id);

    expect(getExercises().find((e) => e.id === light.id)!.lastReps).toBe(9);
    expect(getExercises().find((e) => e.id === normal.id)!.lastReps).toBe(11);
    expect(ended.deload).toBeUndefined();
    expect(ended.lightExerciseIds).toEqual([light.id]);
  });

  it("drops light marks for exercises that weren't done", () => {
    const done = createExercise(makeExercise({ name: "Done" }));
    const skipped = createExercise(makeExercise({ name: "Skipped" }));
    const session = startSession();
    setExerciseLight(session.id, skipped.id, true);
    logSet({ sessionId: session.id, exerciseId: done.id, weight: 20, repsAchieved: 10 });
    const ended = endSession(session.id);
    expect(ended.lightExerciseIds).toBeUndefined();
  });

  it("a whole light session doesn't also keep per-exercise marks", () => {
    const ex = createExercise(makeExercise());
    const session = startSession();
    setExerciseLight(session.id, ex.id, true);
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 10, repsAchieved: 5 });
    const ended = endSession(session.id, { deload: true });
    expect(ended.deload).toBe(true);
    expect(ended.lightExerciseIds).toBeUndefined();
  });

  it("history and 'last time' ignore the light exercise but not the others", () => {
    const light = createExercise(makeExercise({ name: "Light one" }));
    const normal = createExercise(makeExercise({ name: "Normal one" }));
    const first = startSession();
    logSet({ sessionId: first.id, exerciseId: light.id, weight: 30, repsAchieved: 10 });
    logSet({ sessionId: first.id, exerciseId: normal.id, weight: 30, repsAchieved: 10 });
    endSession(first.id);
    const second = startSession();
    setExerciseLight(second.id, light.id, true);
    logSet({ sessionId: second.id, exerciseId: light.id, weight: 15, repsAchieved: 6 });
    logSet({ sessionId: second.id, exerciseId: normal.id, weight: 32.5, repsAchieved: 8 });
    endSession(second.id);

    expect(getExerciseHistory(light.id).find((h) => h.sessionId === second.id)!.deload).toBe(true);
    expect(getExerciseHistory(normal.id).find((h) => h.sessionId === second.id)!.deload).toBeUndefined();
    expect(getLastSessionWeight(light.id, null)).toBe(30);
    expect(getLastSessionWeight(normal.id, null)).toBe(32.5);
  });
});

describe("ending a session that was left open", () => {
  afterEach(() => vi.useRealTimers());

  it("ends at the last set when ended more than 2 hours after it", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T07:00:00Z"));
    const ex = createExercise(makeExercise());
    const session = startSession();
    vi.setSystemTime(new Date("2026-11-30T07:45:00Z"));
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    vi.setSystemTime(new Date("2026-12-01T09:00:00Z")); // ended the next morning
    const ended = endSession(session.id);
    expect(ended.endedAt).toBe("2026-11-30T07:45:00.000Z");
  });

  it("ends now when ended soon after the last set", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T07:00:00Z"));
    const ex = createExercise(makeExercise());
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    vi.setSystemTime(new Date("2026-11-30T07:20:00Z"));
    expect(endSession(session.id).endedAt).toBe("2026-11-30T07:20:00.000Z");
  });

  it("ends now when no sets were logged", () => {
    const session = startSession();
    const now = new Date(Date.now() + 5 * FORGOTTEN_SESSION_GAP_MS);
    expect(sessionEndTime(session.id, now)).toBe(now);
  });

  it("ignores sets without a timestamp (legacy data)", () => {
    const ex = createExercise(makeExercise());
    const session = startSession();
    logSet({ sessionId: session.id, exerciseId: ex.id, weight: 20, repsAchieved: 10 });
    const raw = JSON.parse(localStorage.getItem("lt_session_sets")!);
    localStorage.setItem("lt_session_sets", JSON.stringify(raw.map((x: object) => ({ ...x, t: null }))));
    const now = new Date(Date.now() + 5 * FORGOTTEN_SESSION_GAP_MS);
    expect(sessionEndTime(session.id, now)).toBe(now);
  });
});
