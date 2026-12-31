// ─── Fetching files from the `coach-notes` branch ────────────────────────────
//
// Shared by everything published there (coach notes, key lifts). Never rejects:
// each outcome is reported so the caller can decide what to do with its cache.

const COACH_FILES_BASE = "https://raw.githubusercontent.com/paulrobinson/lifttrack-app/coach-notes/";
const FETCH_TIMEOUT_MS = 10_000;

export type CoachFileResult =
  | { status: "ok"; data: unknown }
  | { status: "missing" }      // the server says there is no such file
  | { status: "malformed" }    // the file is there but isn't JSON
  | { status: "unavailable" }; // offline, timed out or a server error

export function coachFileUrl(fileName: string): string {
  return `${COACH_FILES_BASE}${fileName}`;
}

/** Add a per-minute cache-busting param so a stale browser cache can't hide a new version. */
export function withCacheBuster(url: string, now: Date = new Date()): string {
  return `${url}?t=${Math.floor(now.getTime() / 60_000)}`;
}

/** Fetch and decode one JSON file. `label` starts any console warning. */
export async function fetchCoachFile(
  url: string,
  label: string,
  fetchImpl: typeof fetch = globalThis.fetch,
  now: Date = new Date(),
): Promise<CoachFileResult> {
  if (typeof fetchImpl !== "function") return { status: "unavailable" };
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
  try {
    const res = await fetchImpl(withCacheBuster(url, now), {
      cache: "no-store",
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) {
      console.warn(`${label}: HTTP ${res.status}`);
      return { status: res.status === 404 ? "missing" : "unavailable" };
    }
    return { status: "ok", data: await res.json() };
  } catch (err) {
    console.warn(`${label}: fetch failed`, err);
    return { status: err instanceof SyntaxError ? "malformed" : "unavailable" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
