/** "Include bills": whether the charts count rent and utilities (BILL_CATEGORIES). Off by default, remembered per browser. */
import { useSyncExternalStore } from "react";

const KEY = "include-bills";
const listeners = new Set<() => void>();
let fallback = false; // used when the browser blocks storage

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return fallback;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener); // another tab changed it
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useIncludeBills(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, read, () => false);
  const set = (next: boolean) => {
    try {
      localStorage.setItem(KEY, next ? "on" : "off");
    } catch {
      fallback = next; // storage blocked: still switch, just not remembered
    }
    listeners.forEach((l) => l());
  };
  return [on, set];
}

/** An on/off switch: a sliding knob in a track, then its label. */
export function BillsToggle() {
  const [on, set] = useIncludeBills();
  return (
    <button type="button" role="switch" aria-checked={on} aria-label="Include Bills" className="switch" onClick={() => set(!on)}
            title="Rent and utilities are left out of the charts unless this is on">
      <span className="switch-track" aria-hidden="true"><span className="switch-knob" /></span>
      Include Bills
    </button>
  );
}
