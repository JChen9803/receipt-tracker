/**
 * Form pickers drawn in the app's own style instead of the browser's: a date field (typed as MM/DD/YYYY, with a
 * calendar under it) and a category dropdown that shows each category's colored tile.
 */
import { IconCalendar, IconCheck, IconChevronDown, IconChevronLeft, IconChevronRight, IconSparkles } from "@tabler/icons-react";
import { type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from "react";
import { CATEGORIES } from "../../../shared/types.ts";
import { CategoryTile } from "../categories.tsx";
import { todayIso } from "../format.ts";

/** Closes a popover when you press or tap anywhere outside `ref`. */
function useClickAway(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [ref, open, close]);
}

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** "2026-12-08" → "12/08/2026". */
function toUs(iso: string): string {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${m}/${d}/${y}` : "";
}

/** "12/08/2026" → "2026-12-08", or null if it isn't a real day. */
function fromUs(text: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!match) return null;
  const [m, d, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(y, m - 1, d);
  if (y < 1900 || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return toIso(y, m, d);
}

/** Digits only, with the slashes put in as you type: "1208" → "12/08". */
function maskDate(text: string): string {
  const digits = text.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join("/");
}

function addDays(iso: string, delta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d + delta);
  return toIso(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** A date typed as MM/DD/YYYY, with a calendar that opens under the field. `value` is "YYYY-MM-DD". */
/** Phones get the calendar only: the number keyboard would cover it. */
const touch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

export function DateField({ id, value, onChange, required, check }: {
  id: string; value: string; onChange: (iso: string) => void; required?: boolean; check?: boolean;
}) {
  const [text, setText] = useState(toUs(value));
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const close = useRef(() => setOpen(false)).current;
  useClickAway(wrap, open, close);

  // Keep the text in step when the value changes from the calendar.
  useEffect(() => {
    if (fromUs(text) !== value) setText(toUs(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  function type(raw: string) {
    const masked = maskDate(raw);
    setText(masked);
    const iso = fromUs(masked);
    if (iso) onChange(iso);
    else if (!masked) onChange("");
  }

  function pick(iso: string) {
    onChange(iso);
    setText(toUs(iso));
    setOpen(false);
    input.current?.focus();
  }

  const invalid = text !== "" && !fromUs(text);
  return (
    <div className="picker" ref={wrap}
         onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); input.current?.focus(); } }}>
      <div className={`input-wrap${open ? " open" : ""}${invalid || check ? " check" : ""}`}>
        <IconCalendar size={17} className="field-icon" aria-hidden="true" />
        <input id={id} ref={input} value={text} onChange={(e) => type(e.target.value)} onClick={() => setOpen(true)}
               onBlur={() => { if (invalid) setText(toUs(value)); }}
               onKeyDown={(e) => { if (e.key === "ArrowDown" || (e.altKey && e.key === "ArrowDown")) { e.preventDefault(); setOpen(true); } }}
               inputMode={touch ? "none" : "numeric"} placeholder="MM/DD/YYYY" autoComplete="off" required={required} maxLength={10}
               aria-invalid={invalid || undefined} />
        <button type="button" className="picker-toggle" aria-label={open ? "Close Calendar" : "Open Calendar"} aria-expanded={open}
                onClick={() => setOpen((o) => !o)}>
          <IconChevronDown size={16} className={`menu-chevron${open ? " open" : ""}`} />
        </button>
      </div>
      {open && <Calendar value={value || todayIso()} onPick={pick} />}
    </div>
  );
}

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

function Calendar({ value, onPick }: { value: string; onPick: (iso: string) => void }) {
  const today = todayIso();
  const [month, setMonth] = useState(value.slice(0, 7));
  const [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  // Six rows from the Sunday on or before the 1st, so the popover never changes height.
  const start = toIso(y, m, 1);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i - first.getDay()));
  const shift = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  };
  const title = first.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  return (
    <div className="popover calendar" role="dialog" aria-label="Choose a Date">
      <div className="calendar-head">
        <button type="button" className="icon-btn plain" aria-label="Previous Month" onClick={() => shift(-1)}><IconChevronLeft size={16} /></button>
        <span aria-live="polite">{title}</span>
        <button type="button" className="icon-btn plain" aria-label="Next Month" onClick={() => shift(1)}><IconChevronRight size={16} /></button>
      </div>
      <div className="calendar-grid">
        {WEEKDAYS.map((d, i) => <span key={i} className="calendar-weekday" aria-hidden="true">{d}</span>)}
        {cells.map((iso) => {
          const outside = iso.slice(0, 7) !== month;
          const label = new Date(`${iso}T12:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
          return (
            <button key={iso} type="button" aria-label={label} aria-pressed={iso === value}
                    className={`calendar-day${outside ? " outside" : ""}${iso === today ? " today" : ""}${iso === value ? " selected" : ""}`}
                    onClick={() => onPick(iso)}>
              {Number(iso.slice(8))}
            </button>
          );
        })}
      </div>
      <div className="calendar-foot">
        <button type="button" className="chip" onClick={() => onPick(today)}>Today</button>
        <button type="button" className="chip" onClick={() => onPick(addDays(today, -1))}>Yesterday</button>
      </div>
    </div>
  );
}

const AUTO_LABEL = "Auto (based on the merchant)";

/** Category dropdown: "" means Auto (left out with auto={false}). Each option shows the category's tile, and so does the field once picked. */
export function CategoryField({ id, value, onChange, auto = true, check }: {
  id: string; value: string; onChange: (category: string) => void; auto?: boolean; check?: boolean;
}) {
  const options = auto ? ["", ...CATEGORIES] : [...CATEGORIES];
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const close = useRef(() => setOpen(false)).current;
  useClickAway(wrap, open, close);

  function show() {
    setActive(Math.max(0, options.indexOf(value)));
    setOpen(true);
  }

  // Focus the list when it opens and keep the highlighted option in view.
  useEffect(() => {
    if (open) list.current?.focus();
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, listId]);

  function choose(i: number) {
    onChange(options[i]);
    setOpen(false);
    button.current?.focus();
  }

  function onListKey(e: KeyboardEvent) {
    const last = options.length - 1;
    const moves: Record<string, number> = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: last, PageDown: active + 5, PageUp: active - 5 };
    if (e.key in moves) {
      e.preventDefault();
      setActive(Math.min(last, Math.max(0, moves[e.key])));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (/^[a-z]$/i.test(e.key)) {
      // Jump to the next category starting with that letter.
      const order = [...options.keys()].map((k) => (active + 1 + k) % options.length);
      const hit = order.find((k) => (options[k] || "Auto").toLowerCase().startsWith(e.key.toLowerCase()));
      if (hit !== undefined) setActive(hit);
    }
  }

  return (
    <div className="picker" ref={wrap}>
      <button id={id} ref={button} type="button" className={`input-wrap select-btn${open ? " open" : ""}${check ? " check" : ""}`}
              aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
              onClick={() => (open ? setOpen(false) : show())}
              onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); show(); } }}>
        <OptionLabel category={value} />
        <IconChevronDown size={16} className={`menu-chevron field-icon${open ? " open" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div ref={list} id={listId} className="popover options" role="listbox" tabIndex={-1} aria-label="Category"
             aria-activedescendant={`${listId}-${active}`} onKeyDown={onListKey}>
          {options.map((c, i) => (
            <div key={c || "auto"} id={`${listId}-${i}`} role="option" aria-selected={c === value}
                 className={`option${i === active ? " active" : ""}`}
                 onPointerMove={() => setActive(i)} onClick={() => choose(i)}>
              <OptionLabel category={c} />
              {c === value && <IconCheck size={16} className="option-check" aria-hidden="true" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function OptionLabel({ category }: { category: string }) {
  return (
    <>
      {category ? <CategoryTile category={category} size={26} />
        : <span className="cat-tile auto-tile" aria-hidden="true"><IconSparkles size={14} /></span>}
      <span className="option-name">{category || AUTO_LABEL}</span>
    </>
  );
}
