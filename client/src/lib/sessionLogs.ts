import type { SetLog } from "@/components/types";
import { getExercises, getLastSessionWeight, getSessionSets, type SessionSet } from "./storage";

/**
 * Rebuild the in-memory "completed exercises" list for a session from what is
 * stored. The app keeps this list in memory while a session runs (it drives
 * the sets counter and the end-of-session summary), so after the page is
 * reloaded, for example when iOS discards the tab overnight, it has to be
 * recovered from the stored sets.
 *
 * An exercise with all its sets logged counts as completed, with the trend the
 * card stored. One with only some sets logged is listed too, with `setsDone`
 * and no trend, matching what the exercise card reports.
 */
export function rebuildSetLogs(sessionId: number, separateBars: boolean): SetLog[] {
  const byExercise = new Map<number, SessionSet[]>();
  for (const set of getSessionSets(sessionId)) {
    const list = byExercise.get(set.exerciseId) ?? [];
    list.push(set);
    byExercise.set(set.exerciseId, list);
  }
  const exercises = new Map(getExercises().map((ex) => [ex.id, ex]));
  const logs: SetLog[] = [];
  byExercise.forEach((sets, exerciseId) => {
    const ex = exercises.get(exerciseId);
    if (!ex || sets.length === 0) return;
    const partial = sets.length < ex.sets;
    const counted = sets.slice(0, ex.sets);
    const weight = counted[counted.length - 1].weight;
    const lastSessionWeight = getLastSessionWeight(exerciseId, sessionId);
    logs.push({
      exerciseId,
      exerciseName: ex.name,
      repsAchieved: separateBars || partial
        ? counted.reduce((total, s) => total + s.repsAchieved, 0)
        : counted[counted.length - 1].repsAchieved,
      // The card stores the outcome on the exercise when it completes.
      isDecline: !partial && ex.lastTrend === "down",
      isUp: !partial && ex.lastTrend === "up",
      weight,
      sets: ex.sets,
      weightVsLastSession: lastSessionWeight !== null ? weight - lastSessionWeight : null,
      ...(partial ? { setsDone: sets.length } : {}),
    });
  });
  return logs;
}
