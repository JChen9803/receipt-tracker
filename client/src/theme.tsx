/**
 * Appearance: System (follow the device), Light or Dark. Remembered per browser.
 * The choice goes on <html data-theme>, which styles.css reads; "system" removes it so the
 * prefers-color-scheme rule applies. index.html sets it once before the page draws, so there's no flash.
 */
import { useSyncExternalStore } from "react";
import { IconDeviceDesktop, IconMoon, IconSun } from "@tabler/icons-react";

export type Theme = "system" | "light" | "dark";
const KEY = "theme";
const listeners = new Set<() => void>();
let fallback: Theme = "system"; // used when the browser blocks storage

function read(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return fallback;
  }
}

function apply(theme: Theme) {
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
}

function subscribe(listener: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY && e.key !== null) return;
    apply(read()); // another tab changed it
    listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, read, () => "system" as Theme);
  const set = (next: Theme) => {
    try {
      if (next === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {
      fallback = next; // storage blocked: still switch, just not remembered
    }
    apply(next);
    listeners.forEach((l) => l());
  };
  return [theme, set];
}

const OPTIONS: { key: Theme; label: string; Icon: typeof IconSun }[] = [
  { key: "system", label: "System", Icon: IconDeviceDesktop },
  { key: "light", label: "Light", Icon: IconSun },
  { key: "dark", label: "Dark", Icon: IconMoon },
];

/** Three tiles, each with a tiny preview of the app in that look. */
export function ThemePicker() {
  const [theme, setTheme] = useTheme();
  return (
    <div className="theme-picker" role="radiogroup" aria-label="Appearance">
      {OPTIONS.map(({ key, label, Icon }) => (
        <button key={key} type="button" role="radio" aria-checked={theme === key}
                className={`theme-option${theme === key ? " active" : ""}`} onClick={() => setTheme(key)}
                onKeyDown={(e) => {
                  const i = OPTIONS.findIndex((o) => o.key === key);
                  const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                  if (!step) return;
                  e.preventDefault();
                  const next = OPTIONS[(i + step + OPTIONS.length) % OPTIONS.length];
                  setTheme(next.key);
                  (e.currentTarget.parentElement?.children[OPTIONS.indexOf(next)] as HTMLElement | undefined)?.focus();
                }}
                tabIndex={theme === key ? 0 : -1}>
          <span className={`theme-preview ${key}`} aria-hidden="true">
            <span className="tp-side" /><span className="tp-main"><span className="tp-bar" /><span className="tp-card" /></span>
          </span>
          <span className="theme-label"><Icon size={15} aria-hidden="true" />{label}</span>
        </button>
      ))}
    </div>
  );
}
