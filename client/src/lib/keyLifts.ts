import { coachFileUrl, fetchCoachFile } from "./coachFetch";
import { normaliseExerciseName } from "./coachNotes";

// ─── Key lifts ───────────────────────────────────────────────────────────────
//
// The exercises used to measure strength, listed in `key-lifts.json` on the
// `coach-notes` branch: {"schema": 1, "exercises": ["Exercise name", …]}.
// Kept apart from coach-notes.json because that file is rewritten every night
// and only counts for one day, while this list stays the same until edited.
// Never written into exercises, session logs or exports. Only the last list is
// kept, under its own localStorage key, so the symbols still show offline.

export const KEY_LIFTS_URL = coachFileUrl("key-lifts.json");

const _prefix = (import.meta.env.VITE_STORAGE_PREFIX as string | undefined) ?? "";
export const KEY_LIFTS_CACHE_KEY = `${_prefix}lt_key_lifts_cache`;

/** Normalised exercise names. */
export type KeyLifts = string[];

/** Read the list from an unknown JSON value. Null when it isn't schema 1; bad entries are dropped. */
export function parseKeyLifts(data: unknown): KeyLifts | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  if (d.schema !== 1 || !Array.isArray(d.exercises)) return null;
  const names = d.exercises
    .filter((n): n is string => typeof n === "string")
    .map(normaliseExerciseName)
    .filter((n) => n !== "");
  return Array.from(new Set(names));
}

export function isKeyLift(lifts: KeyLifts, exerciseName: string): boolean {
  return lifts.includes(normaliseExerciseName(exerciseName));
}

export function readCachedKeyLifts(): KeyLifts {
  try {
    const raw = localStorage.getItem(KEY_LIFTS_CACHE_KEY);
    return (raw && parseKeyLifts(JSON.parse(raw))) || [];
  } catch {
    return [];
  }
}

function writeCachedKeyLifts(lifts: KeyLifts): void {
  try {
    if (lifts.length === 0) localStorage.removeItem(KEY_LIFTS_CACHE_KEY);
    else localStorage.setItem(KEY_LIFTS_CACHE_KEY, JSON.stringify({ schema: 1, exercises: lifts }));
  } catch {
    // Storage full / blocked: not important.
  }
}

/**
 * Fetch the current list; never rejects. When the file can't be reached the
 * cached list is used. When it can be reached but is missing, empty or
 * malformed there are no key lifts, and the cached list is cleared so old
 * symbols don't linger.
 */
export async function fetchKeyLifts(
  fetchImpl: typeof fetch = globalThis.fetch,
  now: Date = new Date(),
): Promise<KeyLifts> {
  const result = await fetchCoachFile(KEY_LIFTS_URL, "Key lifts", fetchImpl, now);
  if (result.status === "unavailable") return readCachedKeyLifts();
  const parsed = result.status === "ok" ? parseKeyLifts(result.data) : null;
  if (result.status === "ok" && !parsed) console.warn("Key lifts: unrecognised format");
  const lifts = parsed ?? [];
  writeCachedKeyLifts(lifts);
  return lifts;
}
