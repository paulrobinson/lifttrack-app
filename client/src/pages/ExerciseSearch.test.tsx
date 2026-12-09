import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LiftTracker from "./LiftTracker";
import { createExercise, updateExercise, getSettings, saveSettings } from "@/lib/storage";

Element.prototype.scrollIntoView = vi.fn();

const ex = (name: string, category: string, sortOrder = 0) =>
  createExercise({ name, category, weight: 20, maxReps: 12, sets: 3, lastReps: 8, sortOrder, archived: false });

let pullUps: ReturnType<typeof ex>, dbPress: ReturnType<typeof ex>, inclinePress: ReturnType<typeof ex>, legCurl: ReturnType<typeof ex>;

beforeEach(() => {
  localStorage.clear();
  pullUps = ex("Pull Ups", "Back");
  dbPress = ex("DB Press", "Chest");
  inclinePress = ex("Incline DB Press", "Upper");
  legCurl = ex("Seated Leg Curl", "Legs");
});

async function openSearch() {
  const user = userEvent.setup();
  render(<LiftTracker />);
  await user.click(screen.getByTestId("btn-search"));
  return user;
}

const shown = () => screen.queryAllByTestId(/^exercise-card-\d+$/).map((el) => el.getAttribute("data-testid"));

describe("exercise search", () => {
  it("finds exercises in every group, ignoring case", async () => {
    const user = await openSearch();
    await user.type(screen.getByTestId("input-search"), "press");
    expect(shown()).toEqual([`exercise-card-${dbPress.id}`, `exercise-card-${inclinePress.id}`]);
  });

  it("matches a group name too", async () => {
    const user = await openSearch();
    await user.type(screen.getByTestId("input-search"), "legs");
    expect(shown()).toEqual([`exercise-card-${legCurl.id}`]);
  });

  it("shows the current tab while the box is empty", async () => {
    await openSearch();
    expect(shown()).toEqual([`exercise-card-${inclinePress.id}`]);
  });

  it("says when nothing matches", async () => {
    const user = await openSearch();
    await user.type(screen.getByTestId("input-search"), "zzz");
    expect(screen.getByTestId("search-no-results")).toHaveTextContent('No exercises match "zzz".');
    expect(screen.queryByTestId("btn-remove-group")).toBeNull();
    expect(screen.queryByTestId("btn-add-exercise")).toBeNull();
  });

  it("leaves out retired exercises", async () => {
    updateExercise(dbPress.id, { archived: true });
    const user = await openSearch();
    await user.type(screen.getByTestId("input-search"), "press");
    expect(shown()).toEqual([`exercise-card-${inclinePress.id}`]);
  });

  it("closes and clears with the search button, Escape or a tab", async () => {
    const user = await openSearch();
    await user.type(screen.getByTestId("input-search"), "press");
    await user.click(screen.getByTestId("btn-search"));
    expect(screen.queryByTestId("input-search")).toBeNull();
    expect(shown()).toEqual([`exercise-card-${inclinePress.id}`]);

    await user.click(screen.getByTestId("btn-search"));
    expect(screen.getByTestId("input-search")).toHaveValue("");
    await user.type(screen.getByTestId("input-search"), "press{Escape}");
    expect(screen.queryByTestId("input-search")).toBeNull();

    await user.click(screen.getByTestId("btn-search"));
    await user.type(screen.getByTestId("input-search"), "press");
    await user.click(screen.getByTestId("tab-legs"));
    expect(screen.queryByTestId("input-search")).toBeNull();
    expect(shown()).toEqual([`exercise-card-${legCurl.id}`]);
  });

  it("lets you log sets on a found exercise during a session", async () => {
    saveSettings({ ...getSettings(), showSeparateBars: true });
    const user = userEvent.setup();
    render(<LiftTracker />);
    await user.click(screen.getByTestId("btn-start-session"));
    await user.click(screen.getByTestId("btn-search"));
    await user.type(screen.getByTestId("input-search"), "leg curl");
    const card = screen.getByTestId(`exercise-card-${legCurl.id}`);
    await user.click(within(card).getByTestId("rep-square-set-0-8"));
    expect(screen.getByTestId("session-counter")).toHaveTextContent("1");
  });
});
