import { type RefObject, useLayoutEffect, useRef } from "react";
import type { SummaryRow } from "../../../shared/types.ts";
import { CategoryTile, categoryColor } from "../categories.tsx";
import { money, moneyShort, monthName } from "../format.ts";
import { prefersReducedMotion } from "../motion.ts";

export interface MonthBar {
  label: string; // "2026-11"
  short: string; // "Nov"
  total: number;
  /** Spending per category that month, largest first; drawn as the bar's colored sections. */
  parts?: { label: string; total: number }[];
}

/**
 * Vertical bars, one per month, each split into its categories with its amount on top, and a dashed line at the
 * average month (of months with spending). The key below (or beside it, with `keyBeside`, for short ranges) names the categories' colors and the average. `highlight` is the month drawn at full strength;
 * with `onSelect`, clicking a month picks it. With 4 months or fewer the bars are wider and grouped in the middle. Bars are keyed by month, so moving to the next or previous month slides the whole row sideways (see useSlide).
 */
export function MonthlyBars({ rows, highlight, onSelect, keyBeside = false }:
  { rows: MonthBar[]; highlight?: string; onSelect?: (month: string) => void; keyBeside?: boolean }) {
  const max = Math.max(...rows.map((r) => r.total), 1);
  const active = rows.filter((r) => r.total > 0);
  const average = active.length ? active.reduce((sum, r) => sum + r.total, 0) / active.length : 0;
  const chart = useRef<HTMLDivElement>(null);
  useSlide(chart, rows.map((r) => r.label).join());
  const size = rows.length > 6 ? " many" : rows.length <= 4 ? " few" : "";
  // Categories in the bars, biggest overall first.
  const spent = new Map<string, number>();
  for (const r of rows) for (const p of r.parts ?? []) spent.set(p.label, (spent.get(p.label) ?? 0) + p.total);
  const legend = [...spent].filter(([, total]) => total > 0).sort((a, b) => b[1] - a[1]).map(([label]) => label);
  return (
    <div ref={chart} className={`monthly-chart${keyBeside ? " beside" : ""}`} role="group" aria-label="Spending by Month">
      <div className="plot">
      <div className={`bars${size}${onSelect ? " clickable" : ""}`}>
        {active.length > 1 && (
          <div className="avg-line" style={{ bottom: `${(average / max) * 88}%` }} aria-hidden="true" />
        )}
        {rows.map((r, i) => {
          const current = r.label === highlight;
          const top = (r.parts ?? []).slice(0, 3).map((p) => `${p.label} ${money(p.total)}`).join(", ");
          const label = `${monthName(r.label)}: ${money(r.total)}${top ? ` (${top})` : ""}`;
          const inner = (
            <>
              {r.total > 0 && <span className={`bar-value${current ? " current" : ""}`}>{moneyShort(r.total)}</span>}
              <div className={`bar${current ? " current" : ""}${r.parts?.length ? " split" : ""}`}
                   style={{ height: `${(r.total / max) * 88}%`, animationDelay: `${i * 40}ms` }}>
                {r.parts?.map((p) => (
                  <span key={p.label} className="bar-part" style={{ flexGrow: p.total, background: categoryColor(p.label) }} />
                ))}
              </div>
            </>
          );
          return onSelect ? (
            <button type="button" className="bar-col" key={r.label} data-slide={`bar-${r.label}`} title={label}
                    aria-label={label} aria-pressed={current} onClick={() => onSelect(r.label)}>{inner}</button>
          ) : (
            <div className="bar-col" key={r.label} data-slide={`bar-${r.label}`} title={label} role="img" aria-label={label}>{inner}</div>
          );
        })}
      </div>
      <div className={`bar-labels${size}`} aria-hidden="true">
        {rows.map((r) => <span key={r.label} data-slide={`label-${r.label}`} className={r.label === highlight ? "current" : ""}>{r.short}</span>)}
      </div>
      </div>
      {(legend.length > 0 || active.length > 1) && (
        <div className="chart-key">
          {legend.length > 0 && (
            <ul className="legend" aria-label="Categories">
              {legend.map((c) => <li key={c}><span className="dot" style={{ background: categoryColor(c) }} aria-hidden="true" />{c}</li>)}
            </ul>
          )}
          {active.length > 1 && <span className="avg"><span className="avg-key" aria-hidden="true" />Average Month {money(average)}</span>}
        </div>
      )}
    </div>
  );
}

/**
 * Slides a chart's columns sideways when its set of months changes ("FLIP"): each column that was already there starts
 * from where it used to be and glides to its new place, and a new column slides in from the edge alongside them.
 * The first time a chart appears nothing slides (the bars grow in instead).
 */
function useSlide(ref: RefObject<HTMLElement | null>, key: string) {
  const last = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = [...root.querySelectorAll<HTMLElement>("[data-slide]")];
    const now = new Map(items.map((el) => [el.dataset.slide!, el.getBoundingClientRect().left]));
    const before = last.current;
    last.current = now;
    // How far the columns that stayed have moved; new columns come in from that same distance away.
    const kept = items.find((el) => before.has(el.dataset.slide!));
    if (!kept || prefersReducedMotion()) return;
    const shift = before.get(kept.dataset.slide!)! - now.get(kept.dataset.slide!)!;
    if (!shift) return;
    for (const el of items) {
      const from = before.get(el.dataset.slide!);
      const dx = from === undefined ? shift : from - now.get(el.dataset.slide!)!;
      el.style.transition = "none";
      el.style.transform = `translateX(${dx}px)`;
      if (from === undefined) {
        el.style.opacity = "0";
        el.querySelector<HTMLElement>(".bar")?.style.setProperty("animation", "none"); // slide in, don't also grow
      }
    }
    void root.offsetWidth; // apply the start positions before transitioning away from them
    for (const el of items) {
      el.style.transition = "transform 0.5s var(--ease-out), opacity 0.4s ease-out";
      el.style.transform = "";
      el.style.opacity = "";
    }
  }, [ref, key]);
}

/**
 * Ranked horizontal bars, e.g. spending by category or merchant. Keyed by name, so when the ranking changes (another
 * month, another range) each row slides up or down to its new place while its bar eases to the new width (see useReorder).
 */
export function RankedBars({ rows, limit, colored = true }: { rows: SummaryRow[]; limit?: number; colored?: boolean }) {
  const shown = rows.slice(0, limit);
  const list = useRef<HTMLDivElement>(null);
  useReorder(list, shown.map((r) => `${r.label}:${r.total}`).join());
  if (!rows.length) return <p className="empty">Nothing to show yet.</p>;
  const total = rows.reduce((sum, r) => sum + r.total, 0) || 1;
  return (
    <div ref={list} className="hbars">
      {shown.map((r, i) => {
        const color = colored ? categoryColor(r.label) : "var(--accent)";
        return (
          <div key={r.label} data-rank={r.label}>
            <div className="hbar-top">
              <span>{colored && <CategoryTile category={r.label} size={22} />}<span className="row-title">{r.label || "Unknown"}</span></span>
              <span className="num muted">{money(r.total)}</span>
            </div>
            <div className="hbar-track"><div className="hbar-fill" style={{ width: `${(r.total / total) * 100}%`, background: color, animationDelay: `${i * 50}ms` }} /></div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Animates a ranked list after its rows change ("FLIP"): each row that was already there starts from its old place and
 * bar width and glides to the new ones. React moves a re-ranked row in the DOM, which cancels CSS transitions and
 * replays its grow-in, so this drives both the slide and the width itself. New rows grow in with the CSS animation.
 */
export function useReorder(ref: RefObject<HTMLElement | null>, key: string) {
  const last = useRef(new Map<string, { top: number; width: number }>());
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = [...root.querySelectorAll<HTMLElement>("[data-rank]")];
    const fillOf = (el: HTMLElement) => el.querySelector<HTMLElement>(".hbar-fill")!;
    // offsetTop and offsetWidth are layout values, so a slide that is still running doesn't skew them.
    const now = new Map(items.map((el) => [el.dataset.rank!, { top: el.offsetTop, width: fillOf(el).offsetWidth }]));
    const before = last.current;
    last.current = now;
    if (!before.size || prefersReducedMotion()) return;

    const moving: { el: HTMLElement; fill: HTMLElement; width: string; delay: number }[] = [];
    items.forEach((el, i) => {
      const was = before.get(el.dataset.rank!);
      if (!was) return;
      const is = now.get(el.dataset.rank!)!;
      const fill = fillOf(el);
      fill.style.animation = "none"; // it's been here all along: no grow-in
      if (was.top === is.top && was.width === is.width) return;
      el.style.transition = "none";
      el.style.transform = `translateY(${was.top - is.top}px)`;
      const width = fill.style.width; // the new width React just set
      fill.style.transition = "none";
      fill.style.width = `${was.width}px`;
      moving.push({ el, fill, width, delay: i * 40 });
    });
    void root.offsetWidth; // apply the old positions and widths before transitioning away from them
    for (const { el, fill, width, delay } of moving) {
      el.style.transition = "transform 0.5s var(--ease-out)";
      el.style.transform = "";
      fill.style.transition = `width 0.6s var(--ease-out) ${delay}ms`;
      fill.style.width = width;
    }
  }, [ref, key]);
}
