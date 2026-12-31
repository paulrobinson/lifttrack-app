import { useState, useEffect, useRef } from "react";
import {
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  type Exercise,
  type SessionSet,
  type Settings,
  type RepsInReserve,
  REPS_IN_RESERVE_OPTIONS,
  setExerciseRir,
  updateExercise,
  deleteExercise,
  logSet,
  logSetBulk,
  undoSessionSet,
  deleteSessionSetById,
  getSessionSets,
  getProgressSnapshot,
  getDaysSinceLastDone,
  getLastSessionWeight,
  getLastSessionRir,
  getExerciseHistory,
  getExercises,
} from "@/lib/storage";
import { ExerciseCardBack } from "./ExerciseCardBack";
import { CoachExerciseNoteLine } from "./CoachNotes";
import { KeyLiftCorner } from "./KeyLift";
import { type CoachExerciseNote, type RepTarget, repTargetForSet, repTargetForAllSets } from "@/lib/coachNotes";
import { IconCheck, IconDecline, IconUp, IconEdit, IconStarFilled, IconStarEmpty, IconChart, IconFeather } from "./icons";
import { ExerciseSheet } from "./Dialogs";
import type { SetLog } from "./types";

// ─── computeSetOutcome ──────────────────────────────────────────────────────────

export function computeSetOutcome(
  reps: number,
  weight: number,
  prevReps: number | null,
  prevWeight: number,
): { decline: boolean; up: boolean } {
  const prev = prevReps ?? 0;
  const decline = weight < prevWeight || (reps < prev && weight <= prevWeight);
  const up = !decline && prev > 0 && reps > prev;
  return { decline, up };
}

/**
 * Last session's total reps across `numSets` sets. When the number of sets
 * has changed since, sets beyond last session's count use its single last
 * reps value, and extra old sets are ignored, so the comparison is like for
 * like.
 */
export function previousTotalForSets(lastRepsSets: number[], lastReps: number | null, numSets: number): number {
  let total = 0;
  for (let i = 0; i < numSets; i++) total += lastRepsSets[i] ?? lastReps ?? lastRepsSets[lastRepsSets.length - 1] ?? 0;
  return total;
}

// ─── Rep Bar Row ────────────────────────────────────────────────────────────────

function RepBarRow({ maxReps, minReps, referenceReps, isActive, loggedReps, onTap, testIdSuffix, target = null }: {
  maxReps: number;
  minReps?: number;
  referenceReps: number | null;
  isActive: boolean;
  loggedReps: number | null;
  onTap: (r: number) => void;
  testIdSuffix?: string;
  target?: RepTarget | null; // coach's suggested reps, marked in purple and kept after logging
}) {
  const squares = Array.from({ length: maxReps }, (_, i) => i + 1);
  const suffix = testIdSuffix ?? "";

  const getState = (rep: number) => {
    if (loggedReps !== null) return rep <= loggedReps ? "filled" : "empty";
    return "empty";
  };

  const isBelowMin = (rep: number) => minReps != null && minReps > 1 && rep < minReps;

  const isTarget = (rep: number) => target !== null && rep >= target.min && rep <= target.max;

  const isRefMarker = (rep: number) =>
    loggedReps === null && referenceReps !== null && referenceReps > 0 && rep === referenceReps;

  const showLabel = (rep: number) => {
    if (rep === maxReps) return true;
    if (loggedReps !== null && rep === loggedReps && rep !== maxReps) return true;
    if (loggedReps === null && rep === (referenceReps ?? 0) && rep !== maxReps) return true;
    return false;
  };

  const tappable = isActive && loggedReps === null;

  return (
    <div className="rep-bar" data-testid={`rep-bar${suffix}`}>
      {squares.map((rep) => {
        const state = getState(rep);
        const belowMin = isBelowMin(rep);
        return (
          <button
            key={rep}
            className={`rep-square ${state}${belowMin ? " below-min" : ""} ${tappable ? "tappable" : ""}`}
            onClick={tappable ? () => onTap(rep) : undefined}
            aria-label={`${rep} rep${rep !== 1 ? "s" : ""}`}
            data-testid={`rep-square${suffix}-${rep}`}
            tabIndex={tappable ? 0 : -1}
            style={{ cursor: tappable ? "pointer" : "default" }}
          >
            {isTarget(rep) && <span className="rep-target-marker" data-testid={`rep-target${suffix}-${rep}`} />}
            {isRefMarker(rep) && <span className="rep-ref-marker" />}
            {showLabel(rep) && <span className="rep-label">{rep}</span>}
          </button>
        );
      })}
    </div>
  );
}

// ─── Rep Bar ────────────────────────────────────────────────────────────────────

function RepBar({ exercise, isActive, loggedReps, loggedRepsSets, onTap, onTapSet, onUndoSet, settings, coachNote = null, baseline }: {
  coachNote?: CoachExerciseNote | null;
  /** Last session's reps to mark; defaults to the exercise's current values. */
  baseline?: { lastReps: number | null; lastRepsSets: number[] | null };
  exercise: Exercise;
  isActive: boolean;
  loggedReps: number | null;
  loggedRepsSets?: (number | null)[];
  onTap: (r: number) => void;
  onTapSet?: (i: number, r: number) => void;
  onUndoSet?: (i: number) => void;
  settings: Settings;
}) {
  const initialRefs = useRef({
    lastReps: baseline ? baseline.lastReps : exercise.lastReps,
    lastRepsSets: baseline
      ? (baseline.lastRepsSets ? [...baseline.lastRepsSets] : undefined)
      : (exercise.lastRepsSets ? [...exercise.lastRepsSets] : undefined),
  });

  if (!settings.showSeparateBars) {
    const validRefs = (initialRefs.current.lastRepsSets ?? []).filter((v): v is number => v != null);
    const referenceReps = validRefs.length > 0
      ? Math.min(...validRefs)
      : initialRefs.current.lastReps;
    return (
      <RepBarRow
        maxReps={exercise.maxReps}
        minReps={exercise.minReps}
        referenceReps={referenceReps}
        isActive={isActive}
        loggedReps={loggedReps}
        onTap={onTap}
        target={repTargetForAllSets(coachNote, exercise.sets)}
      />
    );
  }

  // One bar per set the exercise has now. Last session's per-set reps may be
  // for a different number of sets if the exercise was edited since.
  const numBars = exercise.sets;
  const anyLogged = loggedRepsSets?.some((r) => r !== null) ?? false;

  return (
    <>
      <div data-testid="rep-bar-multi">
        {Array.from({ length: numBars }, (_, i) => {
          const ref = initialRefs.current.lastRepsSets?.[i] ?? initialRefs.current.lastReps;
          const setLogged = loggedRepsSets?.[i] ?? null;

          if (setLogged !== null && isActive && onUndoSet) {
            return (
              <div key={i} onClick={() => onUndoSet(i)} style={{ cursor: "pointer" }}
                data-testid={`rep-bar-undo-set-${i}`}>
                <RepBarRow
                  maxReps={exercise.maxReps}
                  minReps={exercise.minReps}
                  referenceReps={ref}
                  isActive={false}
                  loggedReps={setLogged}
                  onTap={() => {}}
                  testIdSuffix={`-set-${i}`}
                  target={repTargetForSet(coachNote, i)}
                />
              </div>
            );
          }

          return (
            <RepBarRow
              key={i}
              maxReps={exercise.maxReps}
              minReps={exercise.minReps}
              referenceReps={ref}
              isActive={isActive && setLogged === null}
              loggedReps={setLogged}
              onTap={(r) => onTapSet?.(i, r)}
              testIdSuffix={`-set-${i}`}
              target={repTargetForSet(coachNote, i)}
            />
          );
        })}
      </div>
      {isActive && anyLogged && onUndoSet && (
        <p className="undo-hint">Tap bar to undo</p>
      )}
    </>
  );
}

// ─── Difficulty Rating ──────────────────────────────────────────────────────────

function DifficultyRating({ value, previous, disabled, flash, onFlashEnd, onSelect }: {
  value: RepsInReserve | null;
  previous: RepsInReserve | null; // rating from the last session, outlined for reference
  disabled: boolean;
  flash: boolean; // briefly flash the buttons as a reminder to rate
  onFlashEnd: () => void;
  onSelect: (rir: RepsInReserve) => void;
}) {
  return (
    <div className="rir-row" data-testid="difficulty-rating">
      <span className="rir-label">Reps left</span>
      <div className={`rir-buttons ${flash ? "rir-flash" : ""}`} onAnimationEnd={onFlashEnd} role="radiogroup" aria-label="Reps left in reserve">
        {REPS_IN_RESERVE_OPTIONS.map((opt) => {
          const selected = value === opt;
          return (
            <button
              key={opt}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${opt} reps left`}
              className="rir-btn"
              data-previous={previous === opt ? "true" : undefined}
              title={previous === opt ? "Last session" : undefined}
              disabled={disabled}
              onClick={(e) => { e.stopPropagation(); onSelect(opt); }}
              data-testid={`rir-btn-${opt}`}
            >
              {opt}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Exercise Card ──────────────────────────────────────────────────────────────

export function ExerciseCard({ exercise, isActive, sessionId, onSetLogged, onSetUndone, onExerciseChanged, onTabSwitch, onFavouriteToggle, settings, coachNote = null, isKeyLift = false, isLight = false, sessionLight = false, onToggleLight }: {
  exercise: Exercise;
  isActive: boolean;
  sessionId: number | null;
  onSetLogged: (log: SetLog) => void;
  onSetUndone: (exerciseId: number) => void;
  onExerciseChanged: () => void;
  onTabSwitch: (cat: string) => void;
  onFavouriteToggle: () => void;
  settings: Settings;
  coachNote?: CoachExerciseNote | null;
  isKeyLift?: boolean;      // used to measure strength: marked with a key in the corner
  isLight?: boolean;        // done light this session (whole session or just this exercise)
  sessionLight?: boolean;   // the whole session is light, so the per-exercise toggle is locked on
  onToggleLight?: () => void;
}) {
  // ── Restore state on remount ──────────────────────────────────────────────
  // Switching tabs unmounts and remounts exercise cards, losing local state.
  // Seed state from the session's stored sets so the card looks correct when
  // the user returns to a tab mid-session.
  const [preloadedSets] = useState<SessionSet[]>(() => {
    if (!sessionId) return [];
    return getSessionSets(sessionId).filter((s) => s.exerciseId === exercise.id);
  });
  const wasLogged = preloadedSets.length > 0;

  // "Last time" baseline. Once sets are logged this session the exercise
  // already holds today's reps, so on remount (tab switch or page reload)
  // take the baseline from the snapshot made when the session started.
  const [baseline] = useState(() => (wasLogged && sessionId ? getProgressSnapshot(sessionId, exercise.id) : null));

  const exerciseInitRef = useRef({
    lastReps: baseline ? baseline.lastReps : wasLogged ? preloadedSets[0].prevLastReps : exercise.lastReps,
    lastRepsSets: baseline
      ? (baseline.lastRepsSets ? [...baseline.lastRepsSets] : null)
      : (exercise.lastRepsSets ? [...exercise.lastRepsSets] : null),
    weight: baseline ? baseline.weight : exercise.weight,
    lastSessionWeight: getLastSessionWeight(exercise.id, sessionId),
    lastTrend: baseline ? (baseline.lastTrend ?? null) : (exercise.lastTrend ?? null),
    lastSessionRir: getLastSessionRir(exercise.id, sessionId),
  });

  // ── Single-bar mode state
  const [loggedReps, setLoggedReps] = useState<number | null>(
    wasLogged ? preloadedSets[preloadedSets.length - 1].repsAchieved : null
  );
  const singleModeSetIdsRef = useRef<number[]>(
    wasLogged ? preloadedSets.map((s) => s.id) : []
  );
  const [isDecline, setIsDecline] = useState(() => {
    if (!wasLogged) return false;
    const prevReps = preloadedSets[0].prevLastReps;
    const currReps = preloadedSets[preloadedSets.length - 1].repsAchieved;
    const prevWeight = exerciseInitRef.current.lastSessionWeight ?? exerciseInitRef.current.weight;
    return computeSetOutcome(currReps, preloadedSets[0].weight, prevReps, prevWeight).decline;
  });
  const [isUp, setIsUp] = useState(() => {
    if (!wasLogged) return false;
    const prevReps = preloadedSets[0].prevLastReps;
    const currReps = preloadedSets[preloadedSets.length - 1].repsAchieved;
    const prevWeight = exerciseInitRef.current.lastSessionWeight ?? exerciseInitRef.current.weight;
    return computeSetOutcome(currReps, preloadedSets[0].weight, prevReps, prevWeight).up;
  });
  const [rir, setRir] = useState<RepsInReserve | null>(() => {
    const rated = preloadedSets.filter((s) => s.rir);
    return rated.length > 0 ? rated[rated.length - 1].rir! : null;
  });
  // Reminder to rate: set when the final set is logged without a rating.
  // Starts false so returning to a tab or reloading doesn't flash again.
  const [flashRir, setFlashRir] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [isFlipped, setIsFlipped] = useState(false);

  // ── Multi-bar mode state
  // Which bar each stored set belongs to: its recorded setIndex, or for older
  // sets without one, the next free bar in the order they were logged.
  const [preloadedSlots] = useState<(SessionSet | null)[]>(() => {
    const slots = Array<SessionSet | null>(exercise.sets).fill(null);
    const unplaced: SessionSet[] = [];
    for (const s of preloadedSets) {
      const i = s.setIndex;
      if (i !== undefined && i >= 0 && i < exercise.sets && slots[i] === null) slots[i] = s;
      else unplaced.push(s);
    }
    for (const s of unplaced) {
      const free = slots.indexOf(null);
      if (free === -1) break;
      slots[free] = s;
    }
    return slots;
  });
  const [loggedRepsSets, setLoggedRepsSets] = useState<(number | null)[]>(() =>
    preloadedSlots.map((s) => (s ? s.repsAchieved : null)));
  const [loggedSetIds, setLoggedSetIds] = useState<(number | null)[]>(() =>
    preloadedSlots.map((s) => (s ? s.id : null)));
  const [loggedOrder, setLoggedOrder] = useState<number[]>(() =>
    preloadedSlots
      .map((s, i) => ({ s, i }))
      .filter((x): x is { s: SessionSet; i: number } => x.s !== null)
      .sort((a, b) => preloadedSets.indexOf(a.s) - preloadedSets.indexOf(b.s))
      .map((x) => x.i));

  // ── Derived
  const isSingleMode = !settings.showSeparateBars;
  const isComplete = isSingleMode
    ? loggedReps !== null
    : loggedRepsSets.every((r) => r !== null);

  // ── Mode-switch sync
  const loggedRepsRef = useRef(loggedReps);
  loggedRepsRef.current = loggedReps;
  const loggedRepsSetsRef = useRef(loggedRepsSets);
  loggedRepsSetsRef.current = loggedRepsSets;
  const loggedSetIdsRef = useRef(loggedSetIds);
  loggedSetIdsRef.current = loggedSetIds;
  // Only sync when the mode actually changes. Running this on mount filled
  // every bar with the last set's reps when an exercise was part-logged, so
  // after a tab switch or reload unlogged sets looked done.
  const syncedModeRef = useRef(isSingleMode);
  useEffect(() => {
    if (syncedModeRef.current === isSingleMode) return;
    syncedModeRef.current = isSingleMode;
    if (isSingleMode) {
      if (loggedRepsSetsRef.current.every((r) => r !== null)) {
        setLoggedReps(Math.min(...(loggedRepsSetsRef.current as number[])));
        singleModeSetIdsRef.current = loggedSetIdsRef.current.filter((id): id is number => id !== null);
      }
    } else {
      if (loggedRepsRef.current !== null) {
        setLoggedRepsSets(Array(exercise.sets).fill(loggedRepsRef.current));
        setLoggedSetIds([...singleModeSetIdsRef.current]);
        setLoggedOrder(Array.from({ length: exercise.sets }, (_, i) => i));
      }
    }
  }, [isSingleMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Outcome computation
  const computeOutcomeForSingle = (reps: number, weight: number) => {
    const { lastReps, lastRepsSets } = exerciseInitRef.current;
    const prevTotal = lastRepsSets && lastRepsSets.length > 1
      ? previousTotalForSets(lastRepsSets, lastReps, exercise.sets)
      : lastReps;
    const currentReps = lastRepsSets && lastRepsSets.length > 1
      ? reps * exercise.sets
      : reps;
    const prevWeight = exerciseInitRef.current.lastSessionWeight ?? exerciseInitRef.current.weight;
    return computeSetOutcome(currentReps, weight, prevTotal, prevWeight);
  };

  const computeOutcomeForMulti = (completedSets: number[], weight: number) => {
    const { lastReps, lastRepsSets } = exerciseInitRef.current;
    const totalCurrent = completedSets.reduce((a, b) => a + b, 0);
    const prevTotal = lastRepsSets && lastRepsSets.length > 1
      ? previousTotalForSets(lastRepsSets, lastReps, completedSets.length)
      : (lastReps !== null ? lastReps * exercise.sets : null);
    const prevWeight = exerciseInitRef.current.lastSessionWeight ?? exerciseInitRef.current.weight;
    return computeSetOutcome(totalCurrent, weight, prevTotal, prevWeight);
  };

  // ── Single-bar commit & tap
  const commitLog = (reps: number, weight: number) => {
    if (!sessionId) return;
    const { decline, up } = computeOutcomeForSingle(reps, weight);
    setLoggedReps(reps);
    setIsDecline(decline);
    setIsUp(up);
    setFlashRir(rir === null);
    const created = logSetBulk({ sessionId, exerciseId: exercise.id, weight, repsAchieved: reps, numSets: exercise.sets, rir });
    singleModeSetIdsRef.current = created.map((s) => s.id);
    updateExercise(exercise.id, { lastTrend: up ? "up" : decline ? "down" : null });
    onExerciseChanged();
    const lsw = exerciseInitRef.current.lastSessionWeight;
    onSetLogged({ exerciseId: exercise.id, exerciseName: exercise.name, repsAchieved: reps, isDecline: decline, isUp: up, weight, sets: exercise.sets, weightVsLastSession: lsw !== null ? weight - lsw : null });
  };

  const handleRepTap = (reps: number) => {
    if (!isActive || !sessionId) return;
    if (loggedReps !== null) {
      setLoggedReps(null); setIsDecline(false); setIsUp(false); setFlashRir(false);
      singleModeSetIdsRef.current.forEach((id) => deleteSessionSetById(id));
      singleModeSetIdsRef.current = [];
      updateExercise(exercise.id, { lastReps: exerciseInitRef.current.lastReps, lastRepsSets: exerciseInitRef.current.lastRepsSets, lastTrend: exerciseInitRef.current.lastTrend });
      onExerciseChanged();
      onSetUndone(exercise.id);
      return;
    }
    commitLog(reps, exercise.weight);
  };

  // ── Multi-bar commit & tap
  // An exercise with only some of its sets logged still counts as done (for
  // the header counter and the end-of-session summary), without a trend.
  const reportPartial = (sets: (number | null)[], weight: number) => {
    const done = sets.filter((r): r is number => r !== null);
    if (done.length === 0) { onSetUndone(exercise.id); return; }
    const lsw = exerciseInitRef.current.lastSessionWeight;
    onSetLogged({
      exerciseId: exercise.id,
      exerciseName: exercise.name,
      repsAchieved: done.reduce((a, b) => a + b, 0),
      isDecline: false,
      isUp: false,
      weight,
      sets: exercise.sets,
      weightVsLastSession: lsw !== null ? weight - lsw : null,
      setsDone: done.length,
    });
  };

  const commitSetLog = (setIndex: number, reps: number, weight: number, currentSets: (number | null)[]) => {
    if (!sessionId) return;
    const newSets = currentSets.map((r, i) => (i === setIndex ? reps : r));
    const newOrder = [...loggedOrder, setIndex];
    setLoggedOrder(newOrder);
    const created = logSet({ sessionId, exerciseId: exercise.id, weight, repsAchieved: reps, setIndex, rir });
    setLoggedSetIds((prev) => { const n = [...prev]; n[setIndex] = created.id; return n; });
    onExerciseChanged();
    if (!newSets.every((r) => r !== null)) {
      reportPartial(newSets, weight);
    } else {
      const { decline, up } = computeOutcomeForMulti(newSets as number[], weight);
      setIsDecline(decline);
      setIsUp(up);
      setFlashRir(rir === null);
      updateExercise(exercise.id, { lastTrend: up ? "up" : decline ? "down" : null });
      const lsw = exerciseInitRef.current.lastSessionWeight;
      onSetLogged({
        exerciseId: exercise.id,
        exerciseName: exercise.name,
        repsAchieved: (newSets as number[]).reduce((a, b) => a + b, 0),
        isDecline: decline,
        isUp: up,
        weight,
        sets: exercise.sets,
        weightVsLastSession: lsw !== null ? weight - lsw : null,
      });
    }
  };

  const handleRepTapSet = (setIndex: number, reps: number) => {
    if (!isActive || !sessionId) return;
    const newSets = loggedRepsSets.map((r, i) => (i === setIndex ? reps : r));
    setLoggedRepsSets(newSets);
    commitSetLog(setIndex, reps, exercise.weight, newSets);
  };

  const handleUndoSet = (setIndex: number) => {
    if (!sessionId || loggedRepsSets[setIndex] === null) return;
    const setId = loggedSetIds[setIndex];
    const wasComplete = loggedRepsSets.every((r) => r !== null);
    setLoggedRepsSets((prev) => { const n = [...prev]; n[setIndex] = null; return n; });
    setLoggedSetIds((prev) => { const n = [...prev]; n[setIndex] = null; return n; });
    setLoggedOrder((prev) => prev.filter((i) => i !== setIndex));
    if (setId !== null) undoSessionSet(setId, setIndex);
    onExerciseChanged();
    if (wasComplete) { setIsDecline(false); setIsUp(false); setFlashRir(false); updateExercise(exercise.id, { lastTrend: exerciseInitRef.current.lastTrend }); }
    reportPartial(loggedRepsSets.map((r, i) => (i === setIndex ? null : r)), exercise.weight);
  };

  // ── Difficulty rating: one option at a time; tapping the selected one clears it
  const handleRirSelect = (option: RepsInReserve) => {
    if (!isActive || !sessionId) return;
    const next = rir === option ? null : option;
    setRir(next);
    setFlashRir(false);
    setExerciseRir(sessionId, exercise.id, next);
  };

  const handleEditSave = (data: Partial<Exercise>) => {
    const updatedData: Partial<Exercise> = { ...data };
    if (data.category && data.category !== exercise.category) {
      onTabSwitch(data.category);
      // Append to the end of the new category so the exercise doesn't land at
      // a sortOrder that collides with exercises already there.
      const allExercises = getExercises();
      const newCatMax = allExercises
        .filter((ex) => ex.category === data.category && !ex.archived)
        .reduce((max, ex) => Math.max(max, ex.sortOrder), -1);
      updatedData.sortOrder = newCatMax + 1;
    }
    updateExercise(exercise.id, updatedData);
    onExerciseChanged();
    setShowEdit(false);
  };

  const cardState = isFlipped ? "" : !isActive ? "idle" : isComplete ? "done" : "active";
  const isArchived = exercise.archived;

  // Build per-set rep data from the previous session for pre-exercise hints
  const prevSetsToCheck: number[] | null = (() => {
    if (exerciseInitRef.current.lastRepsSets) {
      const valid = exerciseInitRef.current.lastRepsSets.filter((r): r is number => r != null);
      if (valid.length > 0) return valid;
    }
    return exerciseInitRef.current.lastReps !== null ? [exerciseInitRef.current.lastReps] : null;
  })();

  const hitMaxRepsLastSession = sessionId !== null && !isComplete && prevSetsToCheck !== null &&
    prevSetsToCheck.some((r) => r >= exercise.maxReps);

  const belowMinRepsLastSession = sessionId !== null && !isComplete &&
    exercise.minReps != null && prevSetsToCheck !== null &&
    prevSetsToCheck.some((r) => r < exercise.minReps!);

  const daysSinceLastDone = getDaysSinceLastDone(exercise.id, sessionId);
  const weightVsLastSession = exerciseInitRef.current.lastSessionWeight !== null
    ? exercise.weight - exerciseInitRef.current.lastSessionWeight!
    : null;

  return (
    <>
      <div
        className={`exercise-card ${cardState} ${isArchived ? "archived-card" : ""}`}
        data-testid={`exercise-card-${exercise.id}`}
      >
        {isKeyLift && !isArchived && <KeyLiftCorner />}
        {isFlipped ? (
          <div key="back" className="card-face-in">
            <ExerciseCardBack
              exercise={exercise}
              history={getExerciseHistory(exercise.id)}
              settings={settings}
              onFlip={() => setIsFlipped(false)}
            />
          </div>
        ) : (
          <div key="front" className="card-face-in">
        {/* Row 1: name + sets label inline + edit */}
        <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "3px" }}>
          <h2 style={{ fontSize: "var(--text-base)", fontWeight: 700, lineHeight: 1.2, minWidth: 0 }} data-testid="exercise-name">
            {exercise.name}
          </h2>
          <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--color-text-muted)", flexShrink: 0 }}>
            {exercise.sets} {exercise.sets === 1 ? "set" : "sets"}
          </span>
          <div style={{ flex: 1 }} />
          {daysSinceLastDone !== null && (
            <span
              style={{
                fontSize: "11px",
                fontWeight: 600,
                color: "var(--color-text-muted)",
                flexShrink: 0,
                opacity: 0.6
              }}
              data-testid="days-since-last-done"
            >
              {daysSinceLastDone}d
            </span>
          )}
          {isActive && onToggleLight && (
            <button
              onClick={(e) => { e.stopPropagation(); if (!sessionLight) onToggleLight(); }}
              className="btn-edit"
              data-testid="btn-exercise-light"
              aria-pressed={isLight}
              aria-label={sessionLight ? "Whole session is light" : isLight ? "Done light: tap to count for progress" : "Mark this exercise as light"}
              title={sessionLight ? "The whole session is light" : isLight ? "Light: not used for progress" : "Mark this exercise as light"}
              disabled={sessionLight}
              style={isLight ? { color: "hsl(200 70% 65%)", opacity: sessionLight ? 0.6 : 1 } : undefined}
            >
              <IconFeather />
            </button>
          )}
          <button
            onClick={() => setIsFlipped(true)}
            className="btn-edit"
            data-testid="btn-flip"
            aria-label="View exercise progress"
          >
            <IconChart />
          </button>
          <button className="btn-edit" onClick={() => setShowEdit(true)} data-testid="btn-edit" aria-label="Edit exercise">
            <IconEdit />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onFavouriteToggle(); }}
            className={`btn-favourite${exercise.isFavourite ? " is-favourite" : ""}`}
            aria-label={exercise.isFavourite ? "Remove from favourites" : "Add to favourites"}
            data-testid="btn-favourite"
          >
            {exercise.isFavourite ? <IconStarFilled /> : <IconStarEmpty />}
          </button>
        </div>

        {/* Row 2: weight · reps  |  Up/Down  |  Tick */}
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <p style={{ fontSize: "var(--text-sm)", color: "var(--color-text-muted)", flex: 1, minWidth: 0 }} data-testid="exercise-weight">
            <span style={{ marginRight: "2px" }} data-testid="icon-dumbbell">🏋️</span>
            <strong style={{ color: "var(--color-text)", fontWeight: 700 }}>{exercise.weight}{settings.weightUnit}</strong>
            {exercise.previousWeight != null && exercise.weightChangedInSession !== sessionId && (
              <span style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)" }} data-testid="previous-weight"> (was {exercise.previousWeight}{settings.weightUnit})</span>
            )}
            {isSingleMode ? (
              loggedReps !== null && <span> · {loggedReps} rep{loggedReps !== 1 ? "s" : ""}</span>
            ) : (
              loggedOrder.length > 0 && !isComplete && (
                <span style={{ color: "var(--color-text-faint)" }}> · {loggedOrder.length}/{exercise.sets} sets</span>
              )
            )}
            {exercise.tempo && <span> · tempo: {exercise.tempo}</span>}
          </p>

          {weightVsLastSession !== null && weightVsLastSession !== 0 && (
            <span
              data-testid={weightVsLastSession > 0 ? "badge-weight-increase" : "badge-weight-decrease"}
              style={{
                display: "inline-flex", alignItems: "center", gap: "2px",
                padding: "2px 7px 2px 5px", borderRadius: "99px",
                background: weightVsLastSession > 0 ? "hsl(220 50% 16%)" : "hsl(45 60% 16%)",
                border: `1px solid ${weightVsLastSession > 0 ? "hsl(220 40% 26%)" : "hsl(45 50% 26%)"}`,
                color: weightVsLastSession > 0 ? "hsl(220 70% 65%)" : "hsl(45 80% 55%)",
                fontSize: "10px", fontWeight: 700,
              }}
            >
              {weightVsLastSession > 0 ? "↑" : "↓"} {weightVsLastSession > 0 ? "+" : ""}{weightVsLastSession}{settings.weightUnit}
            </span>
          )}

          {isActive && isLight && !sessionLight && (
            <span data-testid="badge-exercise-light" style={{ display: "inline-flex", alignItems: "center", gap: "3px", padding: "2px 8px 2px 6px", borderRadius: "99px", background: "hsl(200 50% 14%)", border: "1px solid hsl(200 40% 30%)", color: "hsl(200 70% 65%)", fontSize: "10px", fontWeight: 700 }}>
              Light
            </span>
          )}
          {isComplete && isDecline && !isLight && (
            <span data-testid="badge-down" style={{ display: "inline-flex", alignItems: "center", gap: "3px", padding: "2px 8px 2px 6px", borderRadius: "99px", background: "hsl(25 60% 18%)", border: "1px solid hsl(25 50% 30%)", color: "var(--color-warning)", fontSize: "10px", fontWeight: 700 }}>
              <IconDecline /> Down
            </span>
          )}
          {isComplete && isUp && !isLight && (
            <span data-testid="badge-up" style={{ display: "inline-flex", alignItems: "center", gap: "3px", padding: "2px 8px 2px 6px", borderRadius: "99px", background: "hsl(142 50% 14%)", border: "1px solid hsl(142 40% 25%)", color: "hsl(142 70% 50%)", fontSize: "10px", fontWeight: 700 }}>
              <IconUp /> Up
            </span>
          )}
          {!isComplete && exercise.lastTrend === "down" && (
            <span data-testid="badge-last-down" style={{ display: "inline-flex", alignItems: "center", gap: "3px", padding: "2px 8px 2px 6px", borderRadius: "99px", background: "hsl(25 60% 18%)", border: "1px solid hsl(25 50% 30%)", color: "var(--color-warning)", fontSize: "10px", fontWeight: 700, opacity: 0.7 }}>
              <IconDecline /> Down
            </span>
          )}
          {!isComplete && exercise.lastTrend === "up" && (
            <span data-testid="badge-last-up" style={{ display: "inline-flex", alignItems: "center", gap: "3px", padding: "2px 8px 2px 6px", borderRadius: "99px", background: "hsl(142 50% 14%)", border: "1px solid hsl(142 40% 25%)", color: "hsl(142 70% 50%)", fontSize: "10px", fontWeight: 700, opacity: 0.7 }}>
              <IconUp /> Up
            </span>
          )}

          {isComplete && (
            <span className="done-check" data-testid="done-check">
              <IconCheck />
            </span>
          )}
        </div>

        {/* Rep bar — single mode */}
        {isSingleMode && (
          loggedReps !== null && isActive ? (
            <div onClick={() => { setLoggedReps(null); setIsDecline(false); setIsUp(false); setFlashRir(false); singleModeSetIdsRef.current.forEach((id) => deleteSessionSetById(id)); singleModeSetIdsRef.current = []; updateExercise(exercise.id, { lastReps: exerciseInitRef.current.lastReps, lastRepsSets: exerciseInitRef.current.lastRepsSets, lastTrend: exerciseInitRef.current.lastTrend }); onExerciseChanged(); onSetUndone(exercise.id); }} style={{ cursor: "pointer" }}>
              <RepBar exercise={exercise} isActive={false} loggedReps={loggedReps} onTap={() => {}} settings={settings} coachNote={coachNote} baseline={exerciseInitRef.current} />
              <p className="undo-hint">Tap bar to undo</p>
            </div>
          ) : (
            <RepBar exercise={exercise} isActive={isActive && loggedReps === null} loggedReps={loggedReps} onTap={handleRepTap} settings={settings} coachNote={coachNote} baseline={exerciseInitRef.current} />
          )
        )}

        {/* Rep bar — multi mode */}
        {!isSingleMode && (
          <RepBar
            exercise={exercise}
            isActive={isActive}
            loggedReps={null}
            loggedRepsSets={loggedRepsSets}
            onTap={() => {}}
            onTapSet={handleRepTapSet}
            onUndoSet={handleUndoSet}
            settings={settings}
            coachNote={coachNote}
            baseline={exerciseInitRef.current}
          />
        )}

        {hitMaxRepsLastSession && (
          <div
            data-testid="max-reps-suggestion"
            style={{
              marginTop: "8px",
              borderRadius: "10px",
              padding: "8px 12px",
              background: "hsl(142 40% 13%)",
              border: "1px solid hsl(142 35% 22%)",
              fontSize: "12px",
              fontWeight: 600,
              color: "hsl(142 60% 45%)",
            }}
          >
            Max reps hit last session — consider increasing the weight.{" "}
            <button
              onClick={() => setShowEdit(true)}
              style={{ background: "none", border: "none", cursor: "pointer", color: "hsl(142 60% 45%)", fontWeight: 700, fontSize: "12px", textDecoration: "underline", padding: 0 }}
              data-testid="max-reps-edit-link"
            >
              Edit exercise
            </button>
          </div>
        )}
        {belowMinRepsLastSession && (
          <div
            data-testid="below-min-reps-suggestion"
            style={{
              marginTop: "8px",
              borderRadius: "10px",
              padding: "8px 12px",
              background: "hsl(25 60% 18%)",
              border: "1px solid hsl(25 50% 30%)",
              fontSize: "12px",
              fontWeight: 600,
              color: "var(--color-warning)",
            }}
          >
            Below minimum reps last session — consider reducing the weight.
          </div>
        )}

        {settings.showDifficultyRating && sessionId !== null && (
          <DifficultyRating value={rir} previous={exerciseInitRef.current.lastSessionRir} disabled={!isActive} flash={flashRir} onFlashEnd={() => setFlashRir(false)} onSelect={handleRirSelect} />
        )}

        {coachNote && <CoachExerciseNoteLine note={coachNote} />}
          </div>
        )}
      </div>

      {showEdit && (
        <ExerciseSheet
          exercise={exercise}
          weightUnit={settings.weightUnit}
          onSave={handleEditSave}
          onClose={() => setShowEdit(false)}
          onRetireToggle={() => {
            updateExercise(exercise.id, { archived: !exercise.archived });
            onExerciseChanged();
            setShowEdit(false);
          }}
          onDelete={() => {
            deleteExercise(exercise.id);
            onExerciseChanged();
            setShowEdit(false);
          }}
          onTabSwitch={onTabSwitch}
        />
      )}
    </>
  );
}

// ─── Sortable Exercise Card Wrapper ─────────────────────────────────────────────

export function SortableExerciseCard({ exercise, isReordering, isDropped, isActive, sessionId, onSetLogged, onSetUndone, onExerciseChanged, onTabSwitch, onFavouriteToggle, settings, coachNote = null, isKeyLift = false, isLight = false, sessionLight = false, onToggleLight }: {
  exercise: Exercise;
  isReordering: boolean;
  isDropped: boolean;
  isActive: boolean;
  sessionId: number | null;
  onSetLogged: (log: SetLog) => void;
  onSetUndone: (exerciseId: number) => void;
  onExerciseChanged: () => void;
  onTabSwitch: (cat: string) => void;
  onFavouriteToggle: () => void;
  settings: Settings;
  coachNote?: CoachExerciseNote | null;
  isKeyLift?: boolean;      // used to measure strength: marked with a key in the corner
  isLight?: boolean;
  sessionLight?: boolean;
  onToggleLight?: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: exercise.id });

  const outerStyle: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    position: "relative",
    zIndex: isDragging ? 10 : undefined,
  };

  const innerClass = isDragging
    ? "exercise-drag-active"
    : isDropped
      ? "exercise-drop-confirm"
      : isReordering
        ? "exercise-jiggling"
        : undefined;

  return (
    <div ref={setNodeRef} style={outerStyle} className="exercise-sortable" data-exercise-id={exercise.id} {...attributes} {...listeners}>
      <div className={innerClass}>
        <ExerciseCard
          exercise={exercise}
          isActive={isActive && !isReordering}
          sessionId={sessionId}
          onSetLogged={onSetLogged}
          onSetUndone={onSetUndone}
          onExerciseChanged={onExerciseChanged}
          onTabSwitch={onTabSwitch}
          onFavouriteToggle={onFavouriteToggle}
          settings={settings}
          coachNote={coachNote}
          isKeyLift={isKeyLift}
          isLight={isLight}
          sessionLight={sessionLight}
          onToggleLight={onToggleLight}
        />
      </div>
    </div>
  );
}

