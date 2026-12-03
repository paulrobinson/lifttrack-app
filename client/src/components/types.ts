import type { Exercise } from "@/lib/storage";

export interface SetLog {
  exerciseId: number;
  exerciseName: string;
  repsAchieved: number;
  isDecline: boolean;
  isUp: boolean;
  weight: number;
  sets: number;
  weightVsLastSession: number | null;
  /** Sets logged so far when fewer than `sets`; absent when the exercise is complete. */
  setsDone?: number;
}

export type ParsedExercise = Omit<Exercise, "id">;

export interface ParseError {
  lineIndex: number;
  message: string;
  lines: string[];
}

export type ParseResult =
  | { ok: true; exercises: ParsedExercise[] }
  | { ok: false; error: ParseError };

export type ImportStep = "idle" | "mode" | "choose" | "paste" | "error" | "confirm";
export type ImportMode = "merge" | "replace";
