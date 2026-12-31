import { useEffect, useState } from "react";
import { type KeyLifts, fetchKeyLifts, readCachedKeyLifts } from "@/lib/keyLifts";
import { IconKey } from "./icons";

/**
 * The current key lifts. Refreshes at the same times as the coach notes: on
 * load, when enabled, and when `refreshKey` (the session) changes. When
 * disabled it returns an empty list and never fetches.
 */
export function useKeyLifts(enabled: boolean, refreshKey: unknown): KeyLifts {
  const [lifts, setLifts] = useState<KeyLifts>(() => (enabled ? readCachedKeyLifts() : []));

  useEffect(() => {
    if (!enabled) {
      setLifts([]);
      return;
    }
    let cancelled = false;
    setLifts(readCachedKeyLifts());
    fetchKeyLifts().then((fetched) => {
      if (!cancelled) setLifts(fetched);
    });
    return () => { cancelled = true; };
  }, [enabled, refreshKey]);

  return lifts;
}

const KEY_LIFT_LABEL = "Key lift: do it early";

/** Small key in the top left corner of an exercise card. */
export function KeyLiftCorner() {
  return (
    <span className="key-lift-corner" role="img" aria-label={KEY_LIFT_LABEL} title={KEY_LIFT_LABEL} data-testid="key-lift">
      <IconKey />
    </span>
  );
}
