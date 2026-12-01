/**
 * Randomised session tests: thousands of tap / undo / remount / tab-switch
 * sequences, checking after every step that what the screen shows, what is
 * stored, and each exercise's progression all agree. Seeded, so a failure
 * reports the seed and step that reproduce it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, cleanup, fireEvent } from "@testing-library/react";
import LiftTracker from "./LiftTracker";
import {
  createExercise, getActiveSession, getExercises, getSessionSets, saveSettings, getSettings,
  getProgressSnapshot, endSession, type Exercise,
} from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const card = (id: number) => screen.getByTestId(`exercise-card-${id}`);

function barState(ex: Exercise): (number | null)[] {
  const c = card(ex.id);
  return Array.from({ length: ex.sets }, (_, i) => {
    const filled = c.querySelectorAll(`[data-testid^="rep-square-set-${i}-"].filled`).length;
    return filled > 0 ? filled : null;
  });
}

function storedState(sessionId: number, ex: Exercise): (number | null)[] {
  const slots: (number | null)[] = Array(ex.sets).fill(null);
  for (const s of getSessionSets(sessionId).filter((x) => x.exerciseId === ex.id)) {
    if (s.setIndex !== undefined) slots[s.setIndex] = s.repsAchieved;
  }
  return slots;
}

function runSequence(seed: number, steps: number) {
  localStorage.clear();
  saveSettings({ ...getSettings(), showSeparateBars: true });
  const exercises = [
    createExercise({ name: "Pull Ups", category: "Upper", weight: 0, maxReps: 12, sets: 3, lastReps: 8, lastRepsSets: [8, 7, 8], sortOrder: 0, archived: false }),
    createExercise({ name: "Dips", category: "Upper", weight: 10, maxReps: 10, sets: 2, lastReps: 6, sortOrder: 1, archived: false }),
    createExercise({ name: "Squat", category: "Lower", weight: 60, maxReps: 10, sets: 3, lastReps: 5, lastRepsSets: [5, 5, 5], sortOrder: 0, archived: false }),
  ];
  const rand = rng(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  let view = render(<LiftTracker />);
  fireEvent.click(screen.getByTestId("btn-start-session"));
  const sessionId = getActiveSession()!.id;
  let tab = "Upper";
  const log: string[] = [];

  for (let step = 0; step < steps; step++) {
    const visible = exercises.filter((e) => e.category === tab);
    const ex = pick(visible);
    const bars = barState(ex);
    const r = rand();
    if (r < 0.45) {
      const free = bars.map((b, i) => (b === null ? i : -1)).filter((i) => i >= 0);
      if (free.length) {
        const i = pick(free);
        const reps = 1 + Math.floor(rand() * ex.maxReps);
        log.push(`tap ${ex.name} set ${i} = ${reps}`);
        fireEvent.click(within(card(ex.id)).getByTestId(`rep-square-set-${i}-${reps}`));
      }
    } else if (r < 0.7) {
      const done = bars.map((b, i) => (b !== null ? i : -1)).filter((i) => i >= 0);
      if (done.length) {
        const i = pick(done);
        log.push(`undo ${ex.name} set ${i}`);
        fireEvent.click(within(card(ex.id)).getByTestId(`rep-bar-undo-set-${i}`));
      }
    } else if (r < 0.85) {
      log.push("reload");
      view.unmount();
      view = render(<LiftTracker />);
      fireEvent.click(screen.getByRole("button", { name: tab }));
    } else {
      tab = tab === "Upper" ? "Lower" : "Upper";
      log.push(`tab ${tab}`);
      fireEvent.click(screen.getByRole("button", { name: tab }));
    }

    const where = `seed ${seed}, after: ${log.slice(-6).join(" → ")}`;
    for (const e of exercises.filter((x) => x.category === tab)) {
      // Screen matches storage
      expect(barState(e), `${e.name} bars vs stored (${where})`).toEqual(storedState(sessionId, e));
      // Progression = last session's values with today's logged sets on top
      const snap = getProgressSnapshot(sessionId, e.id)!;
      const stored = getExercises().find((x) => x.id === e.id)!;
      const today = storedState(sessionId, e);
      if (today.every((v) => v === null)) {
        expect(stored.lastReps, `${e.name} lastReps restored (${where})`).toBe(snap.lastReps);
      }
      if (stored.lastRepsSets) {
        const base = snap.lastRepsSets ?? Array(e.sets).fill(snap.lastReps);
        const expected = base.map((b, i) => today[i] ?? b);
        expect(stored.lastRepsSets, `${e.name} lastRepsSets (${where})`).toEqual(expected);
      }
    }
    // Header counter = exercises with every set logged
    const complete = exercises.filter((e) => storedState(sessionId, e).every((v) => v !== null)).length;
    expect(screen.getByTestId("session-counter"), `counter (${where})`).toHaveTextContent(String(complete));
  }
  view.unmount();
  cleanup();
  endSession(sessionId);
}

describe("random session sequences", () => {
  beforeEach(() => localStorage.clear());
  for (let seed = 1; seed <= 20; seed++) {
    it(`separate bars, seed ${seed}`, () => runSequence(seed, 50));
  }
});

// ─── Single bar mode, with switches to separate bars and back ────────────────

function runSingleBarSequence(seed: number, steps: number) {
  localStorage.clear();
  saveSettings({ ...getSettings(), showSeparateBars: false });
  const exercises = [
    createExercise({ name: "Pull Ups", category: "Upper", weight: 0, maxReps: 12, sets: 3, lastReps: 8, lastRepsSets: [8, 7, 8], sortOrder: 0, archived: false }),
    createExercise({ name: "Dips", category: "Upper", weight: 10, maxReps: 10, sets: 2, lastReps: 6, sortOrder: 1, archived: false }),
  ];
  const rand = rng(seed * 7919);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  let view = render(<LiftTracker />);
  fireEvent.click(screen.getByTestId("btn-start-session"));
  const sessionId = getActiveSession()!.id;
  let separate = false;
  const log: string[] = [];
  const setMode = (on: boolean) => {
    saveSettings({ ...getSettings(), showSeparateBars: on });
    separate = on;
    view.unmount();
    view = render(<LiftTracker />);
  };

  for (let step = 0; step < steps; step++) {
    const ex = pick(exercises);
    const r = rand();
    const storedCount = getSessionSets(sessionId).filter((x) => x.exerciseId === ex.id).length;
    if (!separate && r < 0.5) {
      if (storedCount === 0) {
        const reps = 1 + Math.floor(rand() * ex.maxReps);
        log.push(`tap ${ex.name} = ${reps}`);
        fireEvent.click(within(card(ex.id)).getByTestId(`rep-square-${reps}`));
      } else {
        log.push(`undo ${ex.name}`);
        fireEvent.click(within(card(ex.id)).getByTestId("rep-bar"));
      }
    } else if (r < 0.75) {
      log.push("reload");
      view.unmount();
      view = render(<LiftTracker />);
    } else {
      log.push(separate ? "single bar" : "separate bars");
      setMode(!separate);
    }

    const where = `seed ${seed}, after: ${log.slice(-6).join(" → ")}`;
    for (const e of exercises) {
      const stored = getSessionSets(sessionId).filter((x) => x.exerciseId === e.id);
      const done = stored.length >= e.sets;
      expect(within(card(e.id)).queryByTestId("done-check") !== null, `${e.name} done (${where})`).toBe(done);
      if (stored.length === 0) {
        const snap = getProgressSnapshot(sessionId, e.id)!;
        const now = getExercises().find((x) => x.id === e.id)!;
        expect(now.lastReps, `${e.name} lastReps restored (${where})`).toBe(snap.lastReps);
        expect(now.lastRepsSets ?? null, `${e.name} lastRepsSets restored (${where})`).toEqual(snap.lastRepsSets ?? null);
      }
    }
    const complete = exercises.filter((e) => getSessionSets(sessionId).filter((x) => x.exerciseId === e.id).length >= e.sets).length;
    expect(screen.getByTestId("session-counter"), `counter (${where})`).toHaveTextContent(String(complete));
  }
  view.unmount();
  cleanup();
}

describe("random single bar sequences", () => {
  beforeEach(() => localStorage.clear());
  for (let seed = 1; seed <= 15; seed++) {
    it(`single bar, seed ${seed}`, () => runSingleBarSequence(seed, 40));
  }
});
