import { useState, useCallback, useEffect } from "react";
import { rebuildSetLogs } from "@/lib/sessionLogs";
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import {
  type Exercise,
  type Session,
  type Settings,
  initStorage,
  getExercises,
  createExercise,
  saveExercisesOrder,
  getActiveSession,
  startSession,
  endSession,
  setSessionDeload,
  setExerciseLight,
  isExerciseLight,
  updateExercise,
  getCategories,
  addCategory,
  deleteCategory,
  getSettings,
  saveSettings,
} from "@/lib/storage";

import { IconPlus, IconArchive, IconLog, IconSettings, IconTrash, IconStarFilled, IconSearch } from "@/components/icons";
import { Modal, cancelBtnStyle } from "@/components/Modal";
import { ImportButton, ExportModal } from "@/components/ImportExport";
import { SessionHistoryPanel } from "@/components/SessionHistory";
import { ExerciseCard, SortableExerciseCard } from "@/components/ExerciseCard";
import { SettingsPanel, AddCategoryDialog, SessionSummary, ExerciseSheet } from "@/components/Dialogs";
import { exportGymLog } from "@/lib/gymLogExport";
import { findExerciseNote, upcomingLabel } from "@/lib/coachNotes";
import { useCoachNotes, CoachSessionBanner } from "@/components/CoachNotes";
import { isKeyLift } from "@/lib/keyLifts";
import { useKeyLifts } from "@/components/KeyLift";
import { Toaster } from "@/components/ui/toaster";
import { useToast } from "@/hooks/use-toast";
import type { SetLog } from "@/components/types";

// Re-export functions/types used by tests
export { computeSetOutcome } from "@/components/ExerciseCard";
export { parseImportText, buildExportText, encodeState, decodeState } from "@/components/ImportExport";
export { buildHistoryData, getCategorySummary } from "@/components/SessionHistory";
export type { HistoryExerciseEntry, HistorySessionEntry } from "@/components/SessionHistory";

// ─── Constants ──────────────────────────────────────────────────────────────────

const RETIRED_TAB = "Retired";
const FAVOURITES_TAB = "Favourites";

// ─── Main Page ──────────────────────────────────────────────────────────────────

export default function LiftTracker() {
  useEffect(() => { initStorage(); }, []);

  const { toast } = useToast();

  const [exercises, setExercises] = useState<Exercise[]>(() => {
    initStorage();
    return getExercises();
  });
  const [categories, setCategories] = useState<string[]>(() => {
    initStorage();
    return getCategories();
  });
  const [activeSession, setActiveSession] = useState<Session | null>(() => getActiveSession());
  // Completed exercises this session. Rebuilt from storage on load so the
  // counter and the end-of-session summary survive a page reload.
  const [setLogs, setSetLogs] = useState<SetLog[]>(() => {
    const session = getActiveSession();
    return session ? rebuildSetLogs(session.id, getSettings().showSeparateBars) : [];
  });
  const [activeTab, setActiveTab] = useState<string>(() => getCategories()[0] ?? "Back");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showSummary, setShowSummary] = useState(false);
  const [summaryLogs, setSummaryLogs] = useState<SetLog[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [showAddCategoryDialog, setShowAddCategoryDialog] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [endAsLight, setEndAsLight] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [isReordering, setIsReordering] = useState(false);
  const [droppedId, setDroppedId] = useState<number | null>(null);
  const [newlyAddedId, setNewlyAddedId] = useState<number | null>(null);
  const [confirmRemoveGroup, setConfirmRemoveGroup] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState<Settings>(() => getSettings());

  // Coach notes: refetched on load, when enabled, and whenever a session is opened/started.
  const coachNotes = useCoachNotes(settings.showCoachNotes, activeSession?.id ?? null);
  const keyLifts = useKeyLifts(settings.showCoachNotes, activeSession?.id ?? null);
  const coachForLabel = upcomingLabel(coachNotes);
  const coachNoteFor = (name: string) => {
    const note = findExerciseNote(coachNotes, name);
    return note && coachForLabel ? { ...note, forLabel: coachForLabel } : note;
  };

  const handleSettingsChange = useCallback((s: Settings) => {
    saveSettings(s);
    setSettings(s);
  }, []);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { delay: 500, tolerance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 500, tolerance: 5 } }),
  );

  const refreshExercises = useCallback(() => {
    setExercises(getExercises());
  }, []);

  const refreshCategories = useCallback(() => {
    setCategories(getCategories());
  }, []);

  useEffect(() => { setConfirmRemoveGroup(false); }, [activeTab]);

  const handleRemoveCategory = () => {
    const updated = deleteCategory(activeTab);
    setCategories(updated);
    setActiveTab(updated[0] ?? "");
  };

  const isActive = !!activeSession && !activeSession.endedAt;

  const handleStartSession = () => {
    const session = startSession();
    setActiveSession(session);
    setSetLogs([]);
  };

  const isLightSession = activeSession?.deload === true;

  const handleToggleLight = () => {
    if (!activeSession) return;
    const updated = setSessionDeload(activeSession.id, !isLightSession);
    if (updated) setActiveSession(updated);
  };

  const handleToggleExerciseLight = (exerciseId: number) => {
    if (!activeSession) return;
    const updated = setExerciseLight(activeSession.id, exerciseId, !isExerciseLight(activeSession, exerciseId));
    if (updated) setActiveSession(updated);
  };

  const lightProps = (exerciseId: number) => ({
    isLight: isExerciseLight(activeSession, exerciseId),
    sessionLight: isLightSession,
    onToggleLight: () => handleToggleExerciseLight(exerciseId),
  });

  const handleEndSession = (light = false) => {
    if (!activeSession) return;
    const ended = endSession(activeSession.id, { deload: light });
    // Optionally share the full history right away: navigator.share must run
    // synchronously in the click handler or iOS Safari loses the user activation.
    // The exercise list export goes at the top of the file.
    if (settings.shareOnEndSession) {
      exportGymLog((err) => toast({
        title: "Export failed",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      }), { includeExerciseList: true, fileDate: ended.endedAt ? new Date(ended.endedAt) : undefined });
    }
    setSummaryLogs(setLogs.map((l) => ({ ...l, light: light || isExerciseLight(activeSession, l.exerciseId) })));
    setShowSummary(true);
    setActiveSession(null);
    refreshExercises();
  };

  const handleAddExercise = (data: Partial<Exercise>) => {
    const category = data.category ?? categories[0] ?? "Back";
    const catExercises = exercises.filter((ex) => ex.category === category && !ex.archived);
    const maxSortOrder = catExercises.length > 0 ? Math.max(...catExercises.map((ex) => ex.sortOrder)) : -1;
    const newExercise = createExercise({
      name: data.name ?? "New Exercise",
      category,
      weight: data.weight ?? 0,
      maxReps: data.maxReps ?? 12,
      sets: data.sets ?? 3,
      lastReps: null,
      sortOrder: maxSortOrder + 1,
      archived: false,
      ...(data.tempo ? { tempo: data.tempo } : {}),
    });
    refreshExercises();
    setActiveTab(category);
    setShowAddSheet(false);

    // Show toast notification
    toast({
      title: `${newExercise.name} added to ${category}`,
    });

    // Trigger flash animation
    setNewlyAddedId(newExercise.id);
    setTimeout(() => setNewlyAddedId(null), 700);
  };

  // Auto-scroll to newly added exercise
  useEffect(() => {
    if (newlyAddedId !== null) {
      // Wait for next frame to ensure DOM is updated
      requestAnimationFrame(() => {
        const element = document.querySelector(`[data-exercise-id="${newlyAddedId}"]`);
        if (element && typeof element.scrollIntoView === "function") {
          element.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    }
  }, [newlyAddedId]);

  const handleDragStart = useCallback((_event: DragStartEvent) => {
    setIsReordering(true);
  }, []);

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    setIsReordering(false);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setExercises((prev) => {
      const catItems = prev
        .filter((ex) => ex.category === activeTab && !ex.archived)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const oldIndex = catItems.findIndex((ex) => ex.id === active.id);
      const newIndex = catItems.findIndex((ex) => ex.id === over.id);
      const reordered = arrayMove(catItems, oldIndex, newIndex);
      saveExercisesOrder(reordered.map((ex) => ex.id));
      return getExercises();
    });
    const droppedExId = active.id as number;
    setDroppedId(droppedExId);
    setTimeout(() => setDroppedId(null), 700);
  }, [activeTab]);

  const handleSetLogged = useCallback((log: SetLog) => {
    setSetLogs((prev) => [...prev.filter((l) => l.exerciseId !== log.exerciseId), log]);
  }, []);

  const handleSetUndone = useCallback((exerciseId: number) => {
    setSetLogs((prev) => prev.filter((l) => l.exerciseId !== exerciseId));
  }, []);

  const doneCount = setLogs.length;

  const activeExercises = exercises.filter((ex) => !ex.archived);
  const archivedExercises = exercises.filter((ex) => ex.archived);

  const allCategories = [...categories];
  activeExercises.forEach((ex) => {
    if (!allCategories.some((c) => c.toLowerCase() === ex.category.toLowerCase())) {
      allCategories.push(ex.category);
    }
  });

  // Search across every group by exercise name (or group name), ignoring case.
  const searchText = searchQuery.trim().toLowerCase();
  const isSearching = searchOpen && searchText !== "";
  const closeSearch = () => { setSearchOpen(false); setSearchQuery(""); };
  const showTabExtras = !isSearching && activeTab !== RETIRED_TAB && activeTab !== FAVOURITES_TAB;

  const filteredExercises = (() => {
    if (isSearching) {
      return activeExercises
        .filter((ex) => ex.name.toLowerCase().includes(searchText) || ex.category.toLowerCase().includes(searchText))
        .sort((a, b) => a.category.localeCompare(b.category) || a.sortOrder - b.sortOrder);
    }
    if (activeTab === RETIRED_TAB) return archivedExercises.slice().sort((a, b) => a.sortOrder - b.sortOrder);
    if (activeTab === FAVOURITES_TAB) return activeExercises.filter((ex) => ex.isFavourite).sort((a, b) => a.category.localeCompare(b.category) || a.sortOrder - b.sortOrder);
    return activeExercises.filter((ex) => ex.category === activeTab).sort((a, b) => a.sortOrder - b.sortOrder);
  })();

  return (
    <div style={{ minHeight: "100dvh" }}>
      <header className="app-header">
        <div className="header-top">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-label="LiftTrack" style={{ flexShrink: 0 }}>
              <rect width="28" height="28" rx="8" fill="hsl(142 71% 45%)" />
              <rect x="3" y="12" width="22" height="4" rx="2" fill="hsl(142 40% 10%)" />
              <rect x="1" y="9" width="4" height="10" rx="1.5" fill="hsl(142 40% 10%)" />
              <rect x="23" y="9" width="4" height="10" rx="1.5" fill="hsl(142 40% 10%)" />
              <rect x="5" y="7" width="3" height="14" rx="1.2" fill="hsl(142 40% 10%)" />
              <rect x="20" y="7" width="3" height="14" rx="1.2" fill="hsl(142 40% 10%)" />
            </svg>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <div style={{ fontSize: "var(--text-sm)", fontWeight: 700, lineHeight: 1.1 }}>LiftTrack</div>
              {isActive && (
                <svg width="8" height="8" viewBox="0 0 8 8" style={{ flexShrink: 0 }}>
                  <circle cx="4" cy="4" r="4" fill="hsl(142 71% 45%)" />
                </svg>
              )}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button
              onClick={() => setShowHistory(true)}
              title="Session log"
              data-testid="btn-open-log"
              style={{
                display: "flex", alignItems: "center", gap: "4px",
                background: "none", border: "none", cursor: "pointer",
                color: "var(--color-text-muted)", padding: "4px 6px", borderRadius: "8px",
                fontSize: "var(--text-xs)", fontWeight: 600,
                transition: "color 150ms ease",
              }}
              onMouseEnter={(e) => e.currentTarget.style.color = "var(--color-text)"}
              onMouseLeave={(e) => e.currentTarget.style.color = "var(--color-text-muted)"}
            >
              <IconLog />
              Log
            </button>

            <button
              onClick={() => setShowSettings(true)}
              title="Settings"
              data-testid="btn-open-settings"
              aria-label="Settings"
              style={{
                display: "flex", alignItems: "center", justifyContent: "center",
                background: "none", border: "none", cursor: "pointer",
                color: "var(--color-text-muted)", padding: "4px 6px", borderRadius: "8px",
                transition: "color 150ms ease",
              }}
              onMouseEnter={(e) => e.currentTarget.style.color = "var(--color-text)"}
              onMouseLeave={(e) => e.currentTarget.style.color = "var(--color-text-muted)"}
            >
              <IconSettings />
            </button>

            {!isActive ? (
              <button className="btn btn-start" onClick={handleStartSession} data-testid="btn-start-session">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M5 3l14 9-14 9V3z" /></svg>
                Start Workout
              </button>
            ) : (
              <button className="btn btn-end" onClick={() => { setEndAsLight(isLightSession); setConfirmEnd(true); }} data-testid="btn-end-session">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="2" /></svg>
                End
              </button>
            )}
          </div>
        </div>

        {isActive && (
          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: "8px", padding: "0 16px 6px" }}>
            <button
              type="button"
              onClick={handleToggleLight}
              data-testid="toggle-light-session"
              aria-pressed={isLightSession}
              title={isLightSession ? "Light session: not used for progress. Tap to make it a normal session." : "Mark as a light (deload) session"}
              style={{
                fontSize: "var(--text-xs)",
                fontWeight: 700,
                color: isLightSession ? "hsl(200 70% 65%)" : "var(--color-text-muted)",
                background: isLightSession ? "hsl(200 50% 14%)" : "transparent",
                border: `1px solid ${isLightSession ? "hsl(200 40% 30%)" : "var(--color-border)"}`,
                borderRadius: "99px",
                padding: "4px 10px",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                cursor: "pointer",
                whiteSpace: "nowrap",
                transition: "all 200ms ease",
              }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z" />
                <path d="M16 8 2 22" />
              </svg>
              {isLightSession ? "Light session" : "Light"}
            </button>
            <span
              data-testid="session-counter"
              style={{
                fontSize: "var(--text-sm)",
                fontWeight: 700,
                color: doneCount > 0 ? "var(--color-success)" : "var(--color-text-muted)",
                background: doneCount > 0 ? "var(--color-success-dim)" : "var(--color-surface-2, hsl(220 12% 18%))",
                border: `1px solid ${doneCount > 0 ? "hsl(142 40% 28%)" : "var(--color-border)"}`,
                borderRadius: "99px",
                padding: "3px 10px 3px 8px",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                transition: "all 200ms ease",
                whiteSpace: "nowrap",
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6 9 17l-5-5" />
              </svg>
              {doneCount}
            </span>
          </div>
        )}

        <div className="tab-row">
          <div className="tab-bar" data-testid="tab-bar">
            <button
              className={`tab-btn ${searchOpen ? "active-tab" : ""}`}
              onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
              data-testid="btn-search"
              title={searchOpen ? "Close search" : "Search exercises"}
              aria-label={searchOpen ? "Close search" : "Search exercises"}
              aria-pressed={searchOpen}
              style={{ display: "inline-flex", alignItems: "center" }}
            >
              <IconSearch />
            </button>
            {/* Favourites tab — always shown first, star only */}
            <button
              className={`tab-btn ${!isSearching && activeTab === FAVOURITES_TAB ? "active-tab" : ""}`}
              onClick={() => { closeSearch(); setActiveTab(FAVOURITES_TAB); }}
              data-testid="tab-favourites"
              title="Favourites"
              style={{ display: "inline-flex", alignItems: "center", color: activeTab === FAVOURITES_TAB ? "hsl(45 90% 55%)" : "hsl(45 90% 45%)" }}
            >
              <IconStarFilled />
            </button>
            {allCategories.map((cat) => (
              <button
                key={cat}
                className={`tab-btn ${!isSearching && activeTab === cat ? "active-tab" : ""}`}
                onClick={() => { closeSearch(); setActiveTab(cat); }}
                data-testid={`tab-${cat.toLowerCase()}`}
              >
                {cat}
              </button>
            ))}
          </div>
          {/* Pinned to the right, outside the scrolling tabs */}
          <div className="tab-actions" data-testid="tab-actions">
            <button
              onClick={() => setShowAddCategoryDialog(true)}
              data-testid="btn-add-category"
              title="Add category"
              style={{
                display: "flex", alignItems: "center", justifyContent: "center",
                width: "28px", height: "28px", flexShrink: 0,
                background: "none", border: "1px solid var(--color-border)",
                borderRadius: "8px", cursor: "pointer",
                color: "var(--color-text-muted)", fontSize: "18px", lineHeight: 1,
                transition: "color 150ms ease, border-color 150ms ease",
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = "var(--color-success)"; e.currentTarget.style.borderColor = "var(--color-success)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = "var(--color-text-muted)"; e.currentTarget.style.borderColor = "var(--color-border)"; }}
            >
              +
            </button>
            {archivedExercises.length > 0 && (
              <button
                className={`archive-tab ${activeTab === RETIRED_TAB ? "archive-tab-active" : ""}`}
                onClick={() => { closeSearch(); setActiveTab(RETIRED_TAB); }}
                data-testid="tab-retired"
                title="Retired"
                aria-label="Retired"
              >
                <IconArchive />
              </button>
            )}
          </div>
        </div>
        {searchOpen && (
          <div style={{ padding: "8px 0 4px" }}>
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") closeSearch(); }}
              placeholder="Search exercises"
              aria-label="Search exercises"
              data-testid="input-search"
              style={{ width: "100%", padding: "9px 12px", borderRadius: "10px", border: "1px solid var(--color-border)", background: "var(--color-surface)", color: "var(--color-text)", fontSize: "16px" /* 16px stops iOS zooming in */ }}
            />
          </div>
        )}
      </header>

      <main className="content">
        {coachNotes && activeTab !== RETIRED_TAB && <CoachSessionBanner notes={coachNotes} />}

        {filteredExercises.length === 0 ? (
          <div style={{ textAlign: "center", padding: "32px 20px", color: "var(--color-text-faint)" }}>
            <p style={{ fontSize: "var(--text-sm)" }} data-testid={isSearching ? "search-no-results" : undefined}>
              {isSearching
                ? `No exercises match "${searchQuery.trim()}".`
                : activeTab === RETIRED_TAB
                ? "No retired exercises."
                : activeTab === FAVOURITES_TAB
                  ? "No favourite exercises yet."
                  : `No exercises in ${activeTab} yet.`}
            </p>
            {!isSearching && activeTab === FAVOURITES_TAB && (
              <p style={{ fontSize: "var(--text-xs)", color: "var(--color-text-faint)", marginTop: "10px", lineHeight: 1.6 }}>
                Tap the ☆ star on any exercise to add it here.
              </p>
            )}
            {showTabExtras && (
              confirmRemoveGroup ? (
                <div style={{ marginTop: "14px", display: "flex", gap: "8px", justifyContent: "center", alignItems: "center" }}>
                  <span style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)" }}>Remove this group?</span>
                  <button
                    onClick={handleRemoveCategory}
                    style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "var(--text-xs)", fontWeight: 700, color: "hsl(0 70% 60%)", background: "hsl(0 50% 15%)", border: "1px solid hsl(0 50% 30%)", borderRadius: "8px", padding: "4px 10px", cursor: "pointer" }}
                    data-testid="btn-remove-group-confirm"
                  >
                    <IconTrash /> Remove
                  </button>
                  <button
                    onClick={() => setConfirmRemoveGroup(false)}
                    style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)", background: "none", border: "none", cursor: "pointer" }}
                    data-testid="btn-remove-group-cancel"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmRemoveGroup(true)}
                  style={{ marginTop: "14px", fontSize: "var(--text-xs)", fontWeight: 600, color: "hsl(0 60% 55%)", background: "none", border: "none", cursor: "pointer" }}
                  data-testid="btn-remove-group"
                >
                  Remove group
                </button>
              )
            )}
          </div>
        ) : !isSearching && activeTab === RETIRED_TAB ? (
          filteredExercises.map((ex) => (
            <ExerciseCard
              key={`${ex.id}-${activeSession?.id ?? "idle"}`}
              exercise={ex}
              isActive={false}
              sessionId={activeSession?.id ?? null}
              onSetLogged={handleSetLogged}
              onSetUndone={handleSetUndone}
              onExerciseChanged={refreshExercises}
              onTabSwitch={setActiveTab}
              onFavouriteToggle={() => { updateExercise(ex.id, { isFavourite: !ex.isFavourite }); refreshExercises(); }}
              settings={settings}
              coachNote={coachNoteFor(ex.name)}
              isKeyLift={isKeyLift(keyLifts, ex.name)}
              {...lightProps(ex.id)}
            />
          ))
        ) : isSearching || activeTab === FAVOURITES_TAB ? (
          filteredExercises.map((ex) => (
            <ExerciseCard
              key={`${ex.id}-${activeSession?.id ?? "idle"}`}
              exercise={ex}
              isActive={isActive}
              sessionId={activeSession?.id ?? null}
              onSetLogged={handleSetLogged}
              onSetUndone={handleSetUndone}
              onExerciseChanged={refreshExercises}
              onTabSwitch={setActiveTab}
              onFavouriteToggle={() => { updateExercise(ex.id, { isFavourite: !ex.isFavourite }); refreshExercises(); }}
              settings={settings}
              coachNote={coachNoteFor(ex.name)}
              isKeyLift={isKeyLift(keyLifts, ex.name)}
              {...lightProps(ex.id)}
            />
          ))
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={filteredExercises.map((ex) => ex.id)}
              strategy={verticalListSortingStrategy}
            >
              {filteredExercises.map((ex) => (
                <SortableExerciseCard
                  key={`${ex.id}-${activeSession?.id ?? "idle"}`}
                  exercise={ex}
                  isReordering={isReordering}
                  isDropped={droppedId === ex.id || newlyAddedId === ex.id}
                  isActive={isActive && !ex.archived}
                  sessionId={activeSession?.id ?? null}
                  onSetLogged={handleSetLogged}
                  onSetUndone={handleSetUndone}
                  onExerciseChanged={refreshExercises}
                  onTabSwitch={setActiveTab}
                  onFavouriteToggle={() => { updateExercise(ex.id, { isFavourite: !ex.isFavourite }); refreshExercises(); }}
                  settings={settings}
                  coachNote={coachNoteFor(ex.name)}
                  isKeyLift={isKeyLift(keyLifts, ex.name)}
                  {...lightProps(ex.id)}
              {...lightProps(ex.id)}
                />
              ))}
            </SortableContext>
          </DndContext>
        )}

        {showTabExtras && (
          <button
            onClick={() => setShowAddSheet(true)}
            data-testid="btn-add-exercise"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "6px",
              width: "100%",
              padding: "12px",
              background: "transparent",
              border: "1px dashed var(--color-border)",
              borderRadius: "14px",
              color: "var(--color-text-faint)",
              fontSize: "var(--text-sm)",
              fontWeight: 600,
              cursor: "pointer",
              transition: "color 160ms ease, border-color 160ms ease",
              marginTop: "2px",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "var(--color-success)"; e.currentTarget.style.borderColor = "var(--color-success)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "var(--color-text-faint)"; e.currentTarget.style.borderColor = "var(--color-border)"; }}
          >
            <IconPlus /> Add Exercise
          </button>
        )}

        {!isActive && showTabExtras && (
          <p style={{ textAlign: "center", fontSize: "var(--text-xs)", color: "var(--color-text-faint)", marginTop: "4px" }}>
            Tap <strong style={{ color: "var(--color-success)" }}>Start Workout</strong> to begin your session
          </p>
        )}

        <div className="export-import-bar">
          <button
            className="bar-btn"
            onClick={() => setShowExportModal(true)}
            data-testid="btn-export"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Export
          </button>
          <div className="bar-divider" />
          <ImportButton onImport={() => { refreshExercises(); refreshCategories(); }} />
        </div>
      </main>

      <footer className="build-footer">
        Built {new Date(__BUILD_DATE__).toLocaleString(undefined, {
          year: "numeric", month: "short", day: "numeric",
          hour: "2-digit", minute: "2-digit",
          timeZoneName: "short",
        })}
      </footer>

      {showSummary && (
        <SessionSummary logs={summaryLogs} onClose={() => setShowSummary(false)} weightUnit={settings.weightUnit} />
      )}

      {showHistory && (
        <SessionHistoryPanel onClose={() => setShowHistory(false)} weightUnit={settings.weightUnit} />
      )}

      {showSettings && (
        <SettingsPanel
          settings={settings}
          onSettingsChange={handleSettingsChange}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showExportModal && (
        <ExportModal exercises={exercises} onClose={() => setShowExportModal(false)} />
      )}

      {confirmEnd && (
        <Modal onClose={() => setConfirmEnd(false)}>
          <div style={{ textAlign: "center" }}>
            <p style={{ fontWeight: 700, fontSize: "var(--text-base)", marginBottom: "8px" }}>End session?</p>
            <p style={{ fontSize: "var(--text-xs)", color: "var(--color-text-muted)", lineHeight: 1.6, marginBottom: "16px" }} data-testid="end-session-description">
              {endAsLight
                ? "Your sets will be saved and count as a session, but your exercises stay where they were before it."
                : "Your logged reps will be saved and your exercises updated."}
            </p>
            <label
              style={{ display: "flex", alignItems: "flex-start", gap: "10px", textAlign: "left", fontSize: "var(--text-xs)", lineHeight: 1.5, marginBottom: "20px", cursor: "pointer" }}
            >
              <input
                type="checkbox"
                checked={endAsLight}
                onChange={(e) => setEndAsLight(e.target.checked)}
                data-testid="checkbox-light-session"
                style={{ marginTop: "2px", width: "16px", height: "16px", flexShrink: 0 }}
              />
              <span>
                <span style={{ fontWeight: 700 }}>Light session (deload)</span>
                <span style={{ display: "block", color: "var(--color-text-muted)" }}>
                  Not used for progress: no rep or weight changes, and left out of your progress charts.
                </span>
              </span>
            </label>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <button
                className="btn btn-end"
                style={{ width: "100%", justifyContent: "center", padding: "12px" }}
                onClick={() => { setConfirmEnd(false); handleEndSession(endAsLight); }}
                data-testid="btn-end-confirm"
              >
                End session
              </button>
              <button
                onClick={() => setConfirmEnd(false)}
                data-testid="btn-end-cancel"
                style={cancelBtnStyle}
              >
                Resume session
              </button>
            </div>
          </div>
        </Modal>
      )}

      {showAddCategoryDialog && (
        <AddCategoryDialog
          existingCategories={categories}
          onAdd={(name) => {
            const updated = addCategory(name);
            setCategories(updated);
            setActiveTab(name);
            setShowAddCategoryDialog(false);
          }}
          onClose={() => setShowAddCategoryDialog(false)}
        />
      )}

      {showAddSheet && (
        <ExerciseSheet
          defaultCategory={activeTab !== RETIRED_TAB && activeTab !== FAVOURITES_TAB ? activeTab : undefined}
          weightUnit={settings.weightUnit}
          onSave={handleAddExercise}
          onClose={() => setShowAddSheet(false)}
        />
      )}

      <Toaster />
    </div>
  );
}
