import { type RefObject, useLayoutEffect, useRef } from "react";
import type { SummaryRow } from "../../../shared/types.ts";
import { CategoryTile, categoryColor } from "../categories.tsx";
import { money, moneyShort } from "../format.ts";
import { prefersReducedMotion } from "../motion.ts";

/**
 * Vertical bars, one per month, each with its amount on top. `highlight` is the month drawn in the accent color.
 * Bars are keyed by month, so moving to the next or previous month slides the whole row sideways (see useSlide).
 */
export function MonthlyBars({ rows, highlight }: { rows: { label: string; short: string; total: number }[]; highlight?: string }) {
  const max = Math.max(...rows.map((r) => r.total), 1);
  const chart = useRef<HTMLDivElement>(null);
  useSlide(chart, rows.map((r) => r.label).join());
  return (
    <div ref={chart} className="monthly-chart" role="img" aria-label={`Spending by month: ${rows.map((r) => `${r.short} ${money(r.total)}`).join(", ")}`}>
      <div className={`bars${rows.length > 6 ? " many" : ""}`}>
        {rows.map((r, i) => (
          <div className="bar-col" key={r.label} data-slide={`bar-${r.label}`} title={`${r.short}: ${money(r.total)}`}>
            {r.total > 0 && <span className={`bar-value${r.label === highlight ? " current" : ""}`}>{moneyShort(r.total)}</span>}
            <div className={`bar${r.label === highlight ? " current" : ""}`} style={{ height: `${(r.total / max) * 88}%`, animationDelay: `${i * 40}ms` }} />
          </div>
        ))}
      </div>
      <div className="bar-labels">
        {rows.map((r) => <span key={r.label} data-slide={`label-${r.label}`} className={r.label === highlight ? "current" : ""}>{r.short}</span>)}
      </div>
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
 * Ranked horizontal bars, e.g. spending by category or merchant. Keyed by rank, not name: when the order changes
 * between months each bar eases to its new width (a moved element would replay its grow-in instead).
 */
export function RankedBars({ rows, limit, colored = true }: { rows: SummaryRow[]; limit?: number; colored?: boolean }) {
  if (!rows.length) return <p className="empty">Nothing to show yet.</p>;
  const total = rows.reduce((sum, r) => sum + r.total, 0) || 1;
  return (
    <div className="hbars">
      {rows.slice(0, limit).map((r, i) => {
        const color = colored ? categoryColor(r.label) : "var(--accent)";
        return (
          <div key={i}>
            <div className="hbar-top">
              <span>{colored && <CategoryTile category={r.label} size={22} />}<span className="row-title">{r.label || "Unknown"}</span></span>
              <span className="num muted">{money(r.total)}</span>
            </div>
            <div className="hbar-track"><div className="hbar-fill" style={{ width: `${(r.total / total) * 100}%`, background: color, animationDelay: `${i * 50}ms`, transitionDelay: `${i * 40}ms` }} /></div>
          </div>
        );
      })}
    </div>
  );
}
