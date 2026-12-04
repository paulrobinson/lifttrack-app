// ─── localStorage persistence layer ─────────────────────────────────────────
// Replaces the SQLite/Express backend. All data lives in the browser.

export interface Exercise {
  id: number;
  name: string;
  category: string;
  weight: number;
  maxReps: number;
  minReps?: number;
  sets: number;
  lastReps: number | null;
  lastRepsSets?: number[] | null; // per-set rep data (e.g. from "Reps: 10, 10, 10, 9" import)
  tempo?: string;
  lastTrend?: "up" | "down" | null;
  sortOrder: number;
  archived: boolean;
  isFavourite?: boolean;
  previousWeight?: number | null;           // weight before most recent change (for "was X" display)
  weightChangedInSession?: number | null;   // session ID where weight was changed
}

export interface Settings {
  showSeparateBars: boolean;
  weightUnit: "kg" | "lbs";
  showDifficultyRating: boolean;
  shareOnEndSession: boolean;  // open the share sheet with the full history when a session ends
  showCoachNotes: boolean;     // fetch and show the coach's notes for today's session
}

export const DEFAULT_SETTINGS: Settings = { showSeparateBars: false, weightUnit: "kg", showDifficultyRating: false, shareOnEndSession: false, showCoachNotes: false };

/** Difficulty rating: how many more reps the lifter felt they had left ("reps in reserve"). */
export type RepsInReserve = "0" | "1-2" | "3+";
export const REPS_IN_RESERVE_OPTIONS: RepsInReserve[] = ["0", "1-2", "3+"];

/**
 * An exercise's progression state at the start of a session. Kept on the
 * active session so a light (deload) session can put every exercise back to
 * where it was before the session, as if its sets had not been logged.
 */
export interface ProgressSnapshot {
  id: number;
  weight: number;
  lastReps: number | null;
  lastRepsSets?: number[] | null;
  lastTrend?: "up" | "down" | null;
  previousWeight?: number | null;
  weightChangedInSession?: number | null;
}

export interface Session {
  id: number;
  startedAt: string;
  endedAt: string | null;
  archived?: boolean;
  legacy?: boolean; // true when the session predates per-set timestamps (see migrateStorage)
  // Light (deload) session: it still counts as a session, but its reps and
  // weights are ignored for progression, progress charts and "last time".
  deload?: boolean;
  // Exercises done light in an otherwise normal session: treated like a
  // light session, but only for these exercises.
  lightExerciseIds?: number[];
  // Exercise state captured at session start; removed when the session ends.
  progressSnapshot?: ProgressSnapshot[];
}

export interface SessionSet {
  id: number;
  sessionId: number;
  exerciseId: number;
  weight: number;
  repsAchieved: number;
  prevLastReps: number | null;
  t?: string | null; // when the set was logged (ISO 8601 with UTC offset); null for legacy sets
  setIndex?: number; // which bar the set was logged on in separate bars mode (0-based); absent for older sets and single-bar logging
  rir?: RepsInReserve | null; // difficulty rating for the exercise (reps left in reserve), if recorded
}

// ─── Keys ────────────────────────────────────────────────────────────────────

// In preview builds the workflow sets VITE_STORAGE_PREFIX (e.g. "preview_pr42_")
// so preview data is kept separate from production data in localStorage.
const _prefix = (import.meta.env.VITE_STORAGE_PREFIX as string | undefined) ?? "";

const KEYS = {
  exercises:   `${_prefix}lt_exercises`,
  sessions:    `${_prefix}lt_sessions`,
  sessionSets: `${_prefix}lt_session_sets`,
  nextId:      `${_prefix}lt_next_id`,
  categories:  `${_prefix}lt_categories`,
  settings:    `${_prefix}lt_settings`,
} as const;

export const DEFAULT_CATEGORIES = ["Upper", "Lower"];

// ─── ID generator ────────────────────────────────────────────────────────────

function nextId(): number {
  const val = parseInt(localStorage.getItem(KEYS.nextId) ?? "1", 10);
  localStorage.setItem(KEYS.nextId, String(val + 1));
  return val;
}

// ─── Timestamps ──────────────────────────────────────────────────────────────

/**
 * Format a date as ISO 8601 in the device's local time with an explicit UTC
 * offset, e.g. "2026-10-14T18:05:09+01:00". Unlike toISOString() this keeps
 * the wall-clock time the set was actually done at.
 */
export function toIsoWithOffset(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

// ─── Generic helpers ─────────────────────────────────────────────────────────

function load<T>(key: string): T[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]") as T[];
  } catch {
    return [];
  }
}

function save<T>(key: string, data: T[]): void {
  localStorage.setItem(key, JSON.stringify(data));
}

// ─── Seed data (first run only) ──────────────────────────────────────────────

function buildSeeds(): Exercise[] {
  let order = 0;
  const ex = (name: string, category: string, weight: number, maxReps: number, sets: number, lastReps: number): Exercise => ({
    id: nextId(),
    name, category, weight, maxReps, sets,
    lastReps,
    sortOrder: order++,
    archived: false,
  });

  return [
    // ── Upper ──
    ex("Bench Press", "Upper", 60, 10, 3, 8),
    ex("Pull Ups",    "Upper",  0, 12, 3, 6),

    // ── Lower ──
    ex("Back Squat", "Lower", 60, 8, 3, 6),
    ex("Leg Curls",  "Lower", 30, 12, 3, 8),
  ];
}

// ─── Preview build seed data ──────────────────────────────────────────────────

function buildPreviewSeeds(): {
  exercises: Exercise[];
  sessions: Session[];
  sets: SessionSet[];
  categories: string[];
} {
  let sortOrder = 0;
  const mkEx = (
    name: string, category: string, weight: number, maxReps: number, numSets: number,
    lastReps: number, lastRepsSets: number[], isFavourite?: boolean
  ): Exercise => ({
    id: nextId(), name, category, weight, maxReps, sets: numSets, lastReps,
    lastRepsSets, sortOrder: sortOrder++, archived: false,
    ...(isFavourite ? { isFavourite } : {}),
  });

  const bp  = mkEx("Bench Press",       "Upper", 85,   10, 3, 8,  [8, 7, 8],    true);
  const pu  = mkEx("Pull Ups",          "Upper",  0,   12, 3, 11, [10, 11, 11]);
  const ohp = mkEx("Overhead Press",    "Upper", 52.5, 10, 3, 9,  [8, 8, 9]);
  const sq  = mkEx("Back Squat",        "Lower", 105,   8, 3, 7,  [6, 7, 7],    true);
  const rdl = mkEx("Romanian Deadlift", "Lower",  85,  10, 3, 8,  [7, 8, 8]);
  const lc  = mkEx("Leg Curls",         "Lower",  40,  12, 3, 12, [11, 12, 12]);

  const exercises = [bp, pu, ohp, sq, rdl, lc];
  const sessions: Session[] = [];
  const sets: SessionSet[] = [];

  // Track exercise.lastReps between sessions (for accurate prevLastReps on each set)
  const lastRepsTracker: Record<number, number | null> = {
    [bp.id]: null, [pu.id]: null, [ohp.id]: null,
    [sq.id]: null, [rdl.id]: null, [lc.id]: null,
  };

  function addSession(
    dateStr: string,
    sessionExercises: Array<{ ex: Exercise; weight: number; reps: number[] }>
  ): void {
    const session: Session = {
      id: nextId(),
      startedAt: `${dateStr}T09:30:00.000Z`,
      endedAt:   `${dateStr}T10:30:00.000Z`,
    };
    sessions.push(session);
    for (const { ex, weight, reps } of sessionExercises) {
      const prevLastReps = lastRepsTracker[ex.id];
      for (const r of reps) {
        sets.push({ id: nextId(), sessionId: session.id, exerciseId: ex.id, weight, repsAchieved: r, prevLastReps });
      }
      lastRepsTracker[ex.id] = reps[reps.length - 1];
    }
  }

  // 12 sessions alternating upper/lower over ~2 months, showing weight progression
  addSession("2026-02-27", [{ ex: bp, weight: 80, reps: [7, 8, 7] }, { ex: pu, weight: 0, reps: [8, 9, 10] }, { ex: ohp, weight: 50, reps: [7, 8, 8] }]);
  addSession("2026-03-01", [{ ex: sq, weight: 100, reps: [5, 6, 6] }, { ex: rdl, weight: 80, reps: [7, 8, 8] }, { ex: lc, weight: 40, reps: [9, 10, 10] }]);
  addSession("2026-03-05", [{ ex: bp, weight: 80, reps: [8, 8, 7] }, { ex: pu, weight: 0, reps: [9, 10, 10] }, { ex: ohp, weight: 50, reps: [8, 8, 9] }]);
  addSession("2026-03-08", [{ ex: sq, weight: 100, reps: [6, 6, 7] }, { ex: rdl, weight: 80, reps: [8, 8, 9] }, { ex: lc, weight: 40, reps: [10, 10, 11] }]);
  addSession("2026-03-13", [{ ex: bp, weight: 80, reps: [8, 8, 8] }, { ex: pu, weight: 0, reps: [10, 10, 10] }, { ex: ohp, weight: 50, reps: [8, 9, 9] }]);
  addSession("2026-03-17", [{ ex: sq, weight: 100, reps: [6, 7, 7] }, { ex: rdl, weight: 80, reps: [8, 9, 9] }, { ex: lc, weight: 40, reps: [10, 11, 11] }]);
  addSession("2026-03-22", [{ ex: bp, weight: 85, reps: [6, 7, 7] }, { ex: pu, weight: 0, reps: [10, 10, 11] }, { ex: ohp, weight: 50, reps: [8, 9, 9] }]);
  addSession("2026-03-26", [{ ex: sq, weight: 105, reps: [5, 6, 6] }, { ex: rdl, weight: 80, reps: [9, 9, 10] }, { ex: lc, weight: 40, reps: [11, 11, 12] }]);
  addSession("2026-04-01", [{ ex: bp, weight: 85, reps: [7, 7, 8] }, { ex: pu, weight: 0, reps: [11, 11, 10] }, { ex: ohp, weight: 52.5, reps: [7, 8, 8] }]);
  addSession("2026-04-06", [{ ex: sq, weight: 105, reps: [6, 6, 7] }, { ex: rdl, weight: 85, reps: [7, 8, 8] }, { ex: lc, weight: 40, reps: [11, 12, 12] }]);
  addSession("2026-04-12", [{ ex: bp, weight: 85, reps: [8, 7, 8] }, { ex: pu, weight: 0, reps: [10, 11, 11] }, { ex: ohp, weight: 52.5, reps: [8, 8, 9] }]);
  addSession("2026-04-19", [{ ex: sq, weight: 105, reps: [6, 7, 7] }, { ex: lc, weight: 40, reps: [11, 12, 12] }]);

  return { exercises, sessions, sets, categories: ["Upper", "Lower"] };
}

/**
 * Seed sample exercises, sessions, and sets for preview builds.
 * Only runs when storage is empty — safe to call multiple times.
 */
export function seedPreviewData(): void {
  if (localStorage.getItem(KEYS.exercises)) return;
  const { exercises, sessions, sets, categories } = buildPreviewSeeds();
  save(KEYS.exercises, exercises);
  save(KEYS.sessions, sessions);
  save(KEYS.sessionSets, sets);
  localStorage.setItem(KEYS.categories, JSON.stringify(categories));
}

export function initStorage(): void {
  if (!localStorage.getItem(KEYS.exercises)) {
    if (import.meta.env.VITE_STORAGE_PREFIX) {
      seedPreviewData();
    } else {
      save(KEYS.exercises, buildSeeds());
    }
  }
  if (!localStorage.getItem(KEYS.categories)) {
    localStorage.setItem(KEYS.categories, JSON.stringify(DEFAULT_CATEGORIES));
  }
  migrateStorage();
}

/**
 * One-way, idempotent migration to per-set timestamps. Sets stored before
 * timestamps existed have no `t` field: give them `t: null` (nothing else
 * changes, so no data is lost) and flag their sessions `legacy: true`.
 */
export function migrateStorage(): void {
  const sets = load<SessionSet>(KEYS.sessionSets);
  const legacySessionIds = new Set<number>();
  let setsChanged = false;
  const migratedSets = sets.map((s) => {
    if (s.t !== undefined) return s;
    setsChanged = true;
    legacySessionIds.add(s.sessionId);
    return { ...s, t: null };
  });
  if (!setsChanged) return;
  save(KEYS.sessionSets, migratedSets);
  save(KEYS.sessions, getSessions().map((s) =>
    legacySessionIds.has(s.id) ? { ...s, legacy: true } : s
  ));
}

// ─── Categories ───────────────────────────────────────────────────────────────

export function getCategories(): string[] {
  try {
    const stored = localStorage.getItem(KEYS.categories);
    if (!stored) return [...DEFAULT_CATEGORIES];
    return JSON.parse(stored) as string[];
  } catch {
    return [...DEFAULT_CATEGORIES];
  }
}

export function saveCategories(categories: string[]): void {
  localStorage.setItem(KEYS.categories, JSON.stringify(categories));
}

export function addCategory(name: string): string[] {
  const trimmed = name.trim();
  const categories = getCategories();
  if (!trimmed || categories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
    return categories;
  }
  const updated = [...categories, trimmed];
  saveCategories(updated);
  return updated;
}

export function deleteCategory(name: string): string[] {
  const exercises = getExercises();
  const hasExercises = exercises.some((e) => e.category === name && !e.archived);
  if (hasExercises) throw new Error("Cannot remove a group that still has exercises.");
  const updated = getCategories().filter((c) => c !== name);
  saveCategories(updated);
  return updated;
}

/** Merge any category names found in exercises into the stored categories list. */
export function syncCategoriesFromExercises(exercises: { category: string }[]): void {
  const current = getCategories();
  const incoming = exercises.map((e) => e.category).filter(Boolean);
  const newCats = incoming.filter(
    (c) => !current.some((existing) => existing.toLowerCase() === c.toLowerCase())
  );
  if (newCats.length > 0) {
    saveCategories([...current, ...newCats]);
  }
}

/**
 * Replace the exercise list with an imported one. An imported exercise with
 * the same name and group as an existing one keeps that exercise's id (and
 * favourite star), so its logged sessions, progress history and coach notes
 * stay attached. New exercises get new ids; exercises not in the import are
 * removed, as before.
 */
export function replaceExercises(exercises: Omit<Exercise, "id">[]): void {
  const key = (e: { name: string; category: string }) => `${e.category.trim().toLowerCase()}\u0000${e.name.trim().toLowerCase()}`;
  const existing = new Map(getExercises().map((e) => [key(e), e]));
  const used = new Set<number>();
  const withIds = exercises.map((ex) => {
    const match = existing.get(key(ex));
    if (match && !used.has(match.id)) {
      used.add(match.id);
      return { ...ex, id: match.id, ...(match.isFavourite && ex.isFavourite === undefined ? { isFavourite: true } : {}) };
    }
    return { ...ex, id: nextId() };
  });
  save(KEYS.exercises, withIds);
  syncCategoriesFromExercises(exercises);
}

export function mergeExercises(incoming: Omit<Exercise, "id">[]): void {
  const existing = getExercises();
  const maxSortOrder = existing.reduce((max, ex) => Math.max(max, ex.sortOrder), -1);
  const toAdd = incoming.filter(
    (ex) => !existing.some(
      (e) => e.name.toLowerCase() === ex.name.toLowerCase() &&
             e.category.toLowerCase() === ex.category.toLowerCase()
    )
  );
  if (toAdd.length === 0) return;
  const withOrders = toAdd.map((ex, i) => ({ ...ex, sortOrder: maxSortOrder + 1 + i }));
  const withIds = withOrders.map((ex) => ({ ...ex, id: nextId() }));
  save(KEYS.exercises, [...existing, ...withIds]);
  syncCategoriesFromExercises(toAdd);
}

// ─── Exercises ───────────────────────────────────────────────────────────────

export function getExercises(): Exercise[] {
  return load<Exercise>(KEYS.exercises);
}

export function createExercise(data: Omit<Exercise, "id">): Exercise {
  const exercises = getExercises();
  const ex: Exercise = { ...data, id: nextId() };
  save(KEYS.exercises, [...exercises, ex]);
  return ex;
}

export function updateExercise(id: number, data: Partial<Exercise>): Exercise {
  const exercises = getExercises();
  const updated = exercises.map((ex) => ex.id === id ? { ...ex, ...data } : ex);
  save(KEYS.exercises, updated);
  return updated.find((ex) => ex.id === id)!;
}

export function saveExercisesOrder(orderedIds: number[]): void {
  const exercises = getExercises();
  const updated = exercises.map((ex) => {
    const newOrder = orderedIds.indexOf(ex.id);
    return newOrder !== -1 ? { ...ex, sortOrder: newOrder } : ex;
  });
  save(KEYS.exercises, updated);
}

export function deleteExercise(id: number): void {
  const exercises = getExercises();
  // Only allow deleting archived exercises
  const ex = exercises.find((e) => e.id === id);
  if (!ex?.archived) throw new Error("Exercise must be archived before deleting");
  save(KEYS.exercises, exercises.filter((e) => e.id !== id));
}

// ─── Sessions ────────────────────────────────────────────────────────────────

export function getSessions(): Session[] {
  return load<Session>(KEYS.sessions);
}

export function getActiveSession(): Session | null {
  return getSessions().find((s) => s.endedAt === null) ?? null;
}

/** An exercise's state at the start of a session, if the session recorded it. */
export function getProgressSnapshot(sessionId: number, exerciseId: number): ProgressSnapshot | null {
  const session = getSessions().find((s) => s.id === sessionId);
  return session?.progressSnapshot?.find((p) => p.id === exerciseId) ?? null;
}

function snapshotExercise(ex: Exercise): ProgressSnapshot {
  return {
    id: ex.id,
    weight: ex.weight,
    lastReps: ex.lastReps,
    lastRepsSets: ex.lastRepsSets ? [...ex.lastRepsSets] : (ex.lastRepsSets ?? null),
    lastTrend: ex.lastTrend ?? null,
    previousWeight: ex.previousWeight ?? null,
    weightChangedInSession: ex.weightChangedInSession ?? null,
  };
}

export function startSession(): Session {
  const session: Session = {
    id: nextId(),
    startedAt: new Date().toISOString(),
    endedAt: null,
    progressSnapshot: getExercises().map(snapshotExercise),
  };
  save(KEYS.sessions, [...getSessions(), session]);
  return session;
}

/**
 * Put every exercise used in a session back to its state before the session,
 * so a light (deload) session leaves no mark on progression. Uses the
 * snapshot taken at session start; for sessions started before snapshots
 * existed, falls back to each exercise's first set's prevLastReps.
 */
function restoreProgressFromSession(session: Session, onlyIds?: Set<number>): void {
  const sessionSets = getSessionSets(session.id);
  const usedIds = new Set(sessionSets.map((s) => s.exerciseId).filter((id) => !onlyIds || onlyIds.has(id)));
  if (usedIds.size === 0) return;
  const snapshot = new Map((session.progressSnapshot ?? []).map((p) => [p.id, p]));
  save(KEYS.exercises, getExercises().map((ex) => {
    if (!usedIds.has(ex.id)) return ex;
    const snap = snapshot.get(ex.id);
    if (snap) {
      const { id: _id, ...fields } = snap;
      return { ...ex, ...fields };
    }
    const firstSet = sessionSets.find((s) => s.exerciseId === ex.id)!;
    return { ...ex, lastReps: firstSet.prevLastReps };
  }));
}

/** Mark a session as light (deload) or normal. Can be changed at any time while it's active. */
export function setSessionDeload(id: number, deload: boolean): Session | null {
  const sessions = getSessions();
  const updated = sessions.map((s) => {
    if (s.id !== id) return s;
    if (deload) return { ...s, deload: true };
    const { deload: _removed, ...rest } = s;
    return rest;
  });
  save(KEYS.sessions, updated);
  return updated.find((s) => s.id === id) ?? null;
}

/** Whether an exercise was done light in a session: the whole session is light, or just that exercise. */
export function isExerciseLight(session: Pick<Session, "deload" | "lightExerciseIds"> | null | undefined, exerciseId: number): boolean {
  if (!session) return false;
  return session.deload === true || (session.lightExerciseIds ?? []).includes(exerciseId);
}

/** Mark one exercise as light (or normal) in an active session. */
export function setExerciseLight(sessionId: number, exerciseId: number, light: boolean): Session | null {
  const sessions = getSessions();
  const updated = sessions.map((s) => {
    if (s.id !== sessionId) return s;
    const ids = new Set(s.lightExerciseIds ?? []);
    if (light) ids.add(exerciseId); else ids.delete(exerciseId);
    const { lightExerciseIds: _old, ...rest } = s;
    return ids.size > 0 ? { ...rest, lightExerciseIds: [...ids] } : rest;
  });
  save(KEYS.sessions, updated);
  return updated.find((s) => s.id === sessionId) ?? null;
}

/**
 * If a session is ended more than this long after its last set, it was
 * almost certainly left open by mistake, so it's treated as having ended
 * when the last set was logged.
 */
export const FORGOTTEN_SESSION_GAP_MS = 2 * 60 * 60 * 1000;

/** When a session should be recorded as ending: now, or its last set's time if it was left open. */
export function sessionEndTime(sessionId: number, now: Date = new Date()): Date {
  const times = getSessionSets(sessionId)
    .map((s) => (s.t ? Date.parse(s.t) : NaN))
    .filter((t) => !isNaN(t));
  if (times.length === 0) return now;
  const lastSet = Math.max(...times);
  return now.getTime() - lastSet > FORGOTTEN_SESSION_GAP_MS ? new Date(lastSet) : now;
}

/**
 * End a session. It ends as a light (deload) session if `options.deload` is
 * true, or, when the option isn't given, if it was marked light during the
 * session. Otherwise only the exercises marked light are treated as light.
 */
export function endSession(id: number, options: { deload?: boolean } = {}): Session {
  const sessions = getSessions();
  const session = sessions.find((s) => s.id === id);
  const deload = options.deload ?? session?.deload === true;
  const usedIds = new Set(getSessionSets(id).map((s) => s.exerciseId));
  const lightIds = deload ? [] : (session?.lightExerciseIds ?? []).filter((exId) => usedIds.has(exId));
  if (session) {
    if (deload) restoreProgressFromSession(session);
    else if (lightIds.length > 0) restoreProgressFromSession(session, new Set(lightIds));
  }
  const updated = sessions.map((s) => {
    if (s.id !== id) return s;
    const { progressSnapshot: _snapshot, deload: _deload, lightExerciseIds: _light, ...rest } = s;
    return {
      ...rest,
      endedAt: sessionEndTime(id).toISOString(),
      ...(deload ? { deload: true } : {}),
      ...(lightIds.length > 0 ? { lightExerciseIds: lightIds } : {}),
    };
  });
  save(KEYS.sessions, updated);

  // Clear "was X" weight indicators that were already displayed this session.
  // Keep indicators where the weight was changed in this very session — they
  // haven't been shown yet and should appear in the next session.
  const exercises = getExercises();
  const cleared = exercises.map((ex) =>
    ex.previousWeight != null && ex.weightChangedInSession !== id
      ? { ...ex, previousWeight: null, weightChangedInSession: null }
      : ex
  );
  if (cleared !== exercises) save(KEYS.exercises, cleared);

  return updated.find((s) => s.id === id)!;
}

// ─── Session Sets ─────────────────────────────────────────────────────────────

export function getSessionSets(sessionId: number): SessionSet[] {
  return load<SessionSet>(KEYS.sessionSets).filter((s) => s.sessionId === sessionId);
}

export function getAllSessionSets(): SessionSet[] {
  return load<SessionSet>(KEYS.sessionSets);
}

export function archiveSession(id: number): void {
  const sessions = getSessions();
  save(KEYS.sessions, sessions.map((s) => s.id === id ? { ...s, archived: true } : s));
}

export function unarchiveSession(id: number): void {
  const sessions = getSessions();
  save(KEYS.sessions, sessions.map((s) => s.id === id ? { ...s, archived: false } : s));
}

/** Remove a session and its sets from storage without touching any exercise data. */
export function deleteArchivedSession(id: number): void {
  save(KEYS.sessions, getSessions().filter((s) => s.id !== id));
  save(KEYS.sessionSets, load<SessionSet>(KEYS.sessionSets).filter((s) => s.sessionId !== id));
}

export function logSet(params: {
  sessionId: number;
  exerciseId: number;
  weight: number;
  repsAchieved: number;
  setIndex?: number;
  rir?: RepsInReserve | null;
}): SessionSet {
  const { setIndex, rir, ...setParams } = params;
  const exercises = getExercises();
  const ex = exercises.find((e) => e.id === params.exerciseId)!;

  const set: SessionSet = {
    id: nextId(),
    ...setParams,
    prevLastReps: ex.lastReps,
    t: toIsoWithOffset(new Date()),
    ...(setIndex !== undefined ? { setIndex } : {}),
    ...(rir ? { rir } : {}),
  };

  const updates: Partial<Exercise> = { lastReps: params.repsAchieved };
  if (setIndex !== undefined && ex.sets > 1) {
    const prev = ex.lastRepsSets && ex.lastRepsSets.length === ex.sets
      ? [...ex.lastRepsSets]
      : Array(ex.sets).fill(ex.lastReps); // seed unlogged positions with pre-session value
    prev[setIndex] = params.repsAchieved;
    updates.lastRepsSets = prev;
  }
  updateExercise(params.exerciseId, updates);

  const sets = load<SessionSet>(KEYS.sessionSets);
  save(KEYS.sessionSets, [...sets, set]);
  return set;
}

/**
 * Log N identical sets in one call (single-bar mode).
 * Creates one SessionSet per set index and updates both exercise.lastReps
 * and exercise.lastRepsSets atomically.
 */
export function logSetBulk(params: {
  sessionId: number;
  exerciseId: number;
  weight: number;
  repsAchieved: number;
  numSets: number;
  rir?: RepsInReserve | null;
}): SessionSet[] {
  const exercises = getExercises();
  const ex = exercises.find((e) => e.id === params.exerciseId)!;
  const prevLastReps = ex.lastReps;
  const t = toIsoWithOffset(new Date());

  const newSets: SessionSet[] = [];
  const allSets = load<SessionSet>(KEYS.sessionSets);

  for (let i = 0; i < params.numSets; i++) {
    const set: SessionSet = {
      id: nextId(),
      sessionId: params.sessionId,
      exerciseId: params.exerciseId,
      weight: params.weight,
      repsAchieved: params.repsAchieved,
      prevLastReps,
      t,
      ...(params.rir ? { rir: params.rir } : {}),
    };
    newSets.push(set);
    allSets.push(set);
  }

  save(KEYS.sessionSets, allSets);

  const updates: Partial<Exercise> = { lastReps: params.repsAchieved };
  if (params.numSets > 1) {
    updates.lastRepsSets = Array(params.numSets).fill(params.repsAchieved);
  }
  updateExercise(params.exerciseId, updates);

  return newSets;
}

/**
 * Record the difficulty rating for an exercise in a session by stamping it on
 * every set already logged for that exercise. Pass null to clear it.
 */
export function setExerciseRir(sessionId: number, exerciseId: number, rir: RepsInReserve | null): void {
  const sets = load<SessionSet>(KEYS.sessionSets);
  save(KEYS.sessionSets, sets.map((s) => {
    if (s.sessionId !== sessionId || s.exerciseId !== exerciseId) return s;
    if (rir) return { ...s, rir };
    const { rir: _removed, ...rest } = s;
    return rest;
  }));
}

/** The difficulty rating recorded for an exercise in a session, or null if none. */
export function getExerciseRir(sessionId: number, exerciseId: number): RepsInReserve | null {
  const sets = getSessionSets(sessionId).filter((s) => s.exerciseId === exerciseId && s.rir);
  return sets.length > 0 ? sets[sets.length - 1].rir! : null;
}

// ─── Settings ─────────────────────────────────────────────────────────────────

export function getSettings(): Settings {
  try {
    const stored = localStorage.getItem(KEYS.settings);
    if (!stored) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(stored) } as Settings;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(KEYS.settings, JSON.stringify(settings));
}

/** Remove a specific SessionSet by ID without touching exercise.lastReps. */
export function deleteSessionSetById(id: number): void {
  const sets = load<SessionSet>(KEYS.sessionSets);
  save(KEYS.sessionSets, sets.filter((s) => s.id !== id));
}

/**
 * Undo one logged set in separate bars mode: delete it and put the
 * exercise's progression back as if it had never been logged. Its slot in
 * lastRepsSets returns to last session's value, and lastReps to the most
 * recent remaining set this session (or last session's value if none).
 * Uses the snapshot taken at session start; for older sessions without one,
 * falls back to the set's prevLastReps.
 */
export function undoSessionSet(setId: number, setIndex: number): void {
  const sets = load<SessionSet>(KEYS.sessionSets);
  const set = sets.find((s) => s.id === setId);
  if (!set) return;
  const remainingSets = sets.filter((s) => s.id !== setId);
  save(KEYS.sessionSets, remainingSets);

  const ex = getExercises().find((e) => e.id === set.exerciseId);
  if (!ex) return;
  const snapshot = getSessions().find((s) => s.id === set.sessionId)?.progressSnapshot?.find((p) => p.id === ex.id);
  const baseLastReps = snapshot ? snapshot.lastReps : set.prevLastReps;
  const stillLogged = remainingSets.filter((s) => s.sessionId === set.sessionId && s.exerciseId === ex.id);

  const updates: Partial<Exercise> = {
    lastReps: stillLogged.length > 0 ? stillLogged[stillLogged.length - 1].repsAchieved : baseLastReps,
  };
  if (stillLogged.length === 0 && snapshot) {
    updates.lastRepsSets = snapshot.lastRepsSets ?? null;
  } else if (ex.lastRepsSets && setIndex >= 0 && setIndex < ex.lastRepsSets.length) {
    const restored = [...ex.lastRepsSets];
    restored[setIndex] = snapshot?.lastRepsSets?.[setIndex] ?? baseLastReps ?? restored[setIndex];
    updates.lastRepsSets = restored;
  }
  updateExercise(ex.id, updates);
}

export function undoSet(sessionId: number, exerciseId: number): void {
  const sets = load<SessionSet>(KEYS.sessionSets);
  // Find the most recent set for this exercise in this session
  const idx = [...sets].reverse().findIndex(
    (s) => s.sessionId === sessionId && s.exerciseId === exerciseId
  );
  if (idx === -1) return;
  const realIdx = sets.length - 1 - idx;
  const set = sets[realIdx];

  // Restore exercise to its pre-set state
  updateExercise(exerciseId, { lastReps: set.prevLastReps });

  save(KEYS.sessionSets, sets.filter((_, i) => i !== realIdx));
}

// ─── Exercise history ────────────────────────────────────────────────────────

export interface ExerciseSessionHistory {
  sessionId: number;
  date: string;
  weight: number;
  repsPerSet: number[];
  totalReps: number;
  avgReps: number;
  deload?: boolean; // done light (whole session or just this exercise): shown but ignored for progress
}

/**
 * Return per-session history for one exercise, sorted oldest-first.
 * Only includes completed (ended) sessions. Sessions where the exercise was
 * done light are included and flagged with `deload: true`.
 */
export function getExerciseHistory(exerciseId: number): ExerciseSessionHistory[] {
  const allSets = getAllSessionSets();
  const allSessions = getSessions();

  const exerciseSets = allSets.filter((s) => s.exerciseId === exerciseId);
  if (exerciseSets.length === 0) return [];

  const bySession = new Map<number, SessionSet[]>();
  for (const set of exerciseSets) {
    if (!bySession.has(set.sessionId)) bySession.set(set.sessionId, []);
    bySession.get(set.sessionId)!.push(set);
  }

  const sessionMap = new Map(allSessions.map((s) => [s.id, s]));
  const result: ExerciseSessionHistory[] = [];

  for (const [sessionId, sets] of bySession) {
    const session = sessionMap.get(sessionId);
    if (!session || session.endedAt === null) continue;
    const repsPerSet = sets.map((s) => s.repsAchieved);
    const totalReps = repsPerSet.reduce((a, b) => a + b, 0);
    result.push({
      sessionId,
      date: session.startedAt,
      weight: sets[0].weight,
      repsPerSet,
      totalReps,
      avgReps: totalReps / repsPerSet.length,
      ...(isExerciseLight(session, exerciseId) ? { deload: true } : {}),
    });
  }

  return result.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

/**
 * Return the sets logged for an exercise in its most recent completed session,
 * excluding the current active session and sessions where it was done light. Returns []
 * if no history exists.
 */
function getLastSessionSets(exerciseId: number, currentSessionId: number | null): SessionSet[] {
  const exerciseSets = getAllSessionSets().filter(
    (set) => set.exerciseId === exerciseId && set.sessionId !== currentSessionId
  );
  if (exerciseSets.length === 0) return [];

  const sessionMap = new Map(getSessions().map((s) => [s.id, s]));
  const sessionIds = [...new Set(exerciseSets.map((set) => set.sessionId))];
  const completedSessions = sessionIds
    .map((id) => sessionMap.get(id))
    .filter((s): s is Session => s != null && s.endedAt !== null && !isExerciseLight(s, exerciseId));

  if (completedSessions.length === 0) return [];

  const mostRecent = completedSessions.reduce((latest, current) => {
    const diff = new Date(current.startedAt).getTime() - new Date(latest.startedAt).getTime();
    return diff !== 0 ? (diff > 0 ? current : latest) : (current.id > latest.id ? current : latest);
  });

  return exerciseSets.filter((s) => s.sessionId === mostRecent.id);
}

/**
 * Return the weight used for an exercise in its most recent completed session,
 * excluding the current active session. Returns null if no history exists.
 */
export function getLastSessionWeight(exerciseId: number, currentSessionId: number | null): number | null {
  const sets = getLastSessionSets(exerciseId, currentSessionId);
  return sets.length > 0 ? sets[0].weight : null;
}

/**
 * Return the difficulty rating (reps in reserve) recorded for an exercise in
 * its most recent completed session, excluding the current active session.
 * Returns null if there is no previous session or it wasn't rated.
 */
export function getLastSessionRir(exerciseId: number, currentSessionId: number | null): RepsInReserve | null {
  const rated = getLastSessionSets(exerciseId, currentSessionId).filter((s) => s.rir);
  return rated.length > 0 ? rated[rated.length - 1].rir! : null;
}

/**
 * Get the number of days since an exercise was last done.
 * Returns null if the exercise has never been done.
 */
export function getDaysSinceLastDone(exerciseId: number, currentSessionId: number | null): number | null {
  const allSets = getAllSessionSets();
  const allSessions = getSessions();

  // Find all sets for this exercise, excluding the current session
  const exerciseSets = allSets.filter(
    (set) => set.exerciseId === exerciseId && set.sessionId !== currentSessionId
  );

  if (exerciseSets.length === 0) return null;

  // Get unique session IDs and find the most recent one
  const sessionIds = [...new Set(exerciseSets.map((set) => set.sessionId))];
  const exerciseSessions = allSessions.filter((s) => sessionIds.includes(s.id));

  if (exerciseSessions.length === 0) return null;

  // Find the most recent session
  const mostRecentSession = exerciseSessions.reduce((latest, current) => {
    const latestDate = new Date(latest.startedAt);
    const currentDate = new Date(current.startedAt);
    return currentDate > latestDate ? current : latest;
  });

  // Calculate days since
  const lastDate = new Date(mostRecentSession.startedAt);
  const now = new Date();
  const diffTime = Math.abs(now.getTime() - lastDate.getTime());
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

  return diffDays;
}
