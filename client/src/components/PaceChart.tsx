import { type PointerEvent, type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { SummaryRow } from "../../../shared/types.ts";
import { money, moneyShort, monthName, monthRange } from "../format.ts";

/** Whole days between two YYYY-MM-DD dates (b − a), ignoring clocks and daylight saving. */
const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};
const daysBetween = (a: string, b: string) => dayNumber(b) - dayNumber(a);
const addDays = (iso: string, n: number) => new Date((dayNumber(iso) + n) * 86_400_000).toISOString().slice(0, 10);
const shortDate = (iso: string, withDay = true) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", ...(withDay ? { day: "numeric" } : {}), timeZone: "UTC" });

/** Running totals, one per day from `start`, for `length` days. */
function runningTotals(rows: SummaryRow[], start: string, length: number): number[] {
  const perDay = new Array<number>(length).fill(0);
  for (const r of rows) {
    const i = daysBetween(start, r.label);
    if (i >= 0 && i < length) perDay[i] += r.total;
  }
  let sum = 0;
  return perDay.map((v) => Math.round((sum += v) * 100) / 100);
}

/** A round step for the money axis that gives 2 to 4 gridlines. */
function niceStep(max: number): number {
  for (const step of [25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10_000, 20_000, 25_000, 50_000]) if (max / step <= 4) return step;
  return 100_000;
}

/** The pixel size of a box, kept up to date as it resizes, so a chart can draw at its real size. */
function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** Room for the money labels on the left and the dates along the bottom. */
const PAD = { left: 44, right: 12, top: 10, bottom: 24 };

/** Gridlines and money labels for a chart whose top is `max` (a multiple of `step`). */
function MoneyGrid({ max, step, w, y }: { max: number; step: number; w: number; y: (v: number) => number }) {
  return (
    <>
      {Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step).map((v) => (
        <g key={v}>
          <line className={v === 0 ? "pace-axis" : "pace-grid"} x1={PAD.left} x2={PAD.left + w} y1={y(v)} y2={y(v)} />
          <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end">{moneyShort(v)}</text>
        </g>
      ))}
    </>
  );
}

export interface PaceRange {
  start: string; // first day, YYYY-MM-DD
  end: string; // last day
}

/**
 * Spending pace: the running total from the first day of the range to today (solid), against the same days of the
 * period before it (dashed, drawn in full so you can see where it ended up). The key beside it gives the total so far
 * and how far ahead or behind the earlier period it is on the same day. Hover or drag across it to read any day.
 * `names` label the two lines in the key ("This Month", "November"); `thenText` is the earlier period inside a sentence
 * ("November", "the previous 3 months"), and `soFar` goes under the total ("so far this month").
 */
export function PaceChart({ now, then, range, before, today, names, ticks }: {
  now: SummaryRow[]; then: SummaryRow[]; range: PaceRange; before: PaceRange; today: string;
  names: { now: string; then: string; thenText: string; soFar: string }; ticks: "weeks" | "months";
}) {
  const plot = useRef<HTMLDivElement>(null);
  const size = useSize(plot);
  const [hover, setHover] = useState<number | null>(null);

  const length = daysBetween(range.start, range.end) + 1;
  const thenLength = daysBetween(before.start, before.end) + 1;
  const span = Math.max(length, thenLength);
  const todayAt = Math.min(Math.max(daysBetween(range.start, today), 0), length - 1);
  const nowTotals = runningTotals(now, range.start, todayAt + 1);
  const thenTotals = runningTotals(then, before.start, thenLength);
  const hasThen = thenTotals[thenLength - 1] > 0;
  const soFar = nowTotals[todayAt];
  const thenSameDay = thenTotals[Math.min(todayAt, thenLength - 1)];
  const diff = Math.round((soFar - thenSameDay) * 100) / 100;

  const pad = PAD;
  const w = Math.max(size.w - pad.left - pad.right, 1);
  const h = Math.max(size.h - pad.top - pad.bottom, 1);
  const top = Math.max(soFar, hasThen ? thenTotals[thenLength - 1] : 0, 1);
  const step = niceStep(top);
  const max = Math.ceil((top * 1.04) / step) * step;
  const x = (i: number) => pad.left + (span > 1 ? (i / (span - 1)) * w : w / 2);
  const y = (v: number) => pad.top + h - (v / max) * h;
  const line = (values: number[]) => values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");

  const tickDays: number[] = [];
  for (let i = 0; i < length; i++) {
    const date = addDays(range.start, i);
    if (ticks === "weeks" ? i % 7 === 0 : date.endsWith("-01")) tickDays.push(i);
  }

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left - pad.left) / w) * (span - 1));
    setHover(Math.min(Math.max(i, 0), span - 1));
  }

  const hoverNow = hover !== null && hover <= todayAt ? nowTotals[hover] : null;
  const hoverThen = hover !== null && hasThen && hover < thenLength ? thenTotals[hover] : null;
  const label = `${names.now}: ${money(soFar)} so far${hasThen ? `, against ${money(thenSameDay)} by the same day in ${names.thenText}` : ""}.`;

  return (
    <div className="pace">
      <div className="pace-plot" ref={plot}>
        {size.w > 0 && (
          <svg width={size.w} height={size.h} role="img" aria-label={label}
               onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
            <MoneyGrid max={max} step={step} w={w} y={y} />
            {tickDays.map((i) => (
              <text key={i} x={x(i)} y={pad.top + h + 17} textAnchor={i === 0 ? "start" : "middle"}>
                {shortDate(addDays(range.start, i), ticks === "weeks")}
              </text>
            ))}
            {hasThen && <polyline className="pace-then" points={line(thenTotals)} />}
            <polygon className="pace-area" points={`${x(0)},${y(0)} ${line(nowTotals)} ${x(todayAt)},${y(0)}`} />
            {/* pathLength lets the CSS draw the line in from the left, whatever its real length. */}
            <g key={`${range.start}-${size.w}`}>
              <polyline className="pace-halo" points={line(nowTotals)} />
              <polyline className="pace-now thick" pathLength={1} points={line(nowTotals)} />
            </g>
            {hasThen && <circle className="pace-dot then" cx={x(todayAt)} cy={y(thenSameDay)} r={3.5} />}
            <g className="pace-today">
              <circle className="pace-pulse" cx={x(todayAt)} cy={y(soFar)} r={5} />
              <circle className="pace-dot" cx={x(todayAt)} cy={y(soFar)} r={5.5} />
              <text className="pace-today-label" x={x(todayAt) < pad.left + w - 70 ? x(todayAt) + 10 : x(todayAt) - 10} y={y(soFar) - 8}
                    textAnchor={x(todayAt) < pad.left + w - 70 ? "start" : "end"}>Today · {moneyShort(soFar)}</text>
            </g>
            {hover !== null && (
              <g className="pace-hover">
                <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + h} />
                {hoverThen !== null && <circle className="pace-dot then" cx={x(hover)} cy={y(hoverThen)} r={3.5} />}
                {hoverNow !== null && <circle className="pace-dot" cx={x(hover)} cy={y(hoverNow)} r={4.5} />}
              </g>
            )}
          </svg>
        )}
        {hover !== null && (hoverNow !== null || hoverThen !== null) && (
          <div className="pace-tip" style={{ left: Math.min(Math.max(x(hover), 70), size.w - 70) }}>
            {hoverNow !== null && <div><strong>{money(hoverNow)}</strong> <span className="faint">by {shortDate(addDays(range.start, hover))}</span></div>}
            {hoverThen !== null && <div>{money(hoverThen)} <span className="faint">by {shortDate(addDays(before.start, hover))}</span></div>}
          </div>
        )}
      </div>

      <div className="pace-key">
        <div><div className="now num">{money(soFar)}</div>{names.soFar}</div>
        {hasThen ? (
          <>
            <div>{money(thenSameDay)} by {shortDate(addDays(before.start, Math.min(todayAt, thenLength - 1)))}</div>
            <div className={diff > 0 ? "up" : diff < 0 ? "down" : ""}>
              {diff === 0 ? `Same pace as ${names.thenText}` : `${diff > 0 ? "▲" : "▼"} ${money(Math.abs(diff))} ${diff > 0 ? "ahead of" : "behind"} ${names.thenText}`}
            </div>
          </>
        ) : <div>Nothing to compare with in {names.thenText}.</div>}
        <div className="pace-swatch"><i className="now" aria-hidden="true" />{names.now}</div>
        {hasThen && <div className="pace-swatch"><i className="then" aria-hidden="true" />{names.then}</div>}
      </div>
    </div>
  );
}

/**
 * Spending pace month by month: one line per month, each adding up that month's spending from the 1st to the 31st on
 * the same axis, so you can see which months ran hot early and how this one compares. This month is the solid accent
 * line (thicker, with a halo, a pulsing dot at today and its name beside it); earlier months each have their own color
 * (the same color for the same month every year) and are fainter the older they are. The key lists each month's total;
 * pointing at one picks out its line. Hover or drag across the chart to read every month on that day.
 * `months` are "YYYY-MM", oldest first; `days` are the per-day totals for all of them.
 */
/** One color per month of the year, January first, none of them the accent blue this month is drawn in. */
const MONTH_COLORS = [
  "#e5484d", "#f76b15", "#e2a336", "#7cb518", "#30a46c", "#12a594",
  "#05a2c2", "#8e4ec6", "#d6409f", "#ad7f58", "#ab4aba", "#9a9b3c",
];
const monthColor = (month: string) => MONTH_COLORS[Number(month.slice(5, 7)) - 1];

export function MonthPace({ days, months, today }: { days: SummaryRow[]; months: string[]; today: string }) {
  const plot = useRef<HTMLDivElement>(null);
  const size = useSize(plot);
  const [hover, setHover] = useState<number | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const thisMonth = today.slice(0, 7);
  // Months with no spending (before you started, say) are left out, except this one.
  const lines = months.map((month) => {
    const { start, end } = monthRange(month);
    const length = month === thisMonth ? Number(today.slice(8, 10)) : daysBetween(start, end) + 1;
    const totals = runningTotals(days, start, Math.max(length, 1));
    const current = month === thisMonth;
    return { month, totals, total: totals[totals.length - 1], current, color: current ? "var(--accent)" : monthColor(month), fade: 0.8 };
  }).filter((l) => l.current || l.total > 0);
  // Older months fade out a little: the month before this one is the strongest.
  lines.forEach((l, i) => { l.fade = lines.length > 1 ? 0.4 + 0.45 * (i / (lines.length - 1)) : 0.8; });
  const current = lines.find((l) => l.current);

  const w = Math.max(size.w - PAD.left - PAD.right, 1);
  const h = Math.max(size.h - PAD.top - PAD.bottom, 1);
  const top = Math.max(...lines.map((l) => l.total), 1);
  const step = niceStep(top);
  const max = Math.ceil((top * 1.04) / step) * step;
  const x = (day: number) => PAD.left + (day / 30) * w; // day 0 is the 1st, day 30 the 31st
  const y = (v: number) => PAD.top + h - (v / max) * h;
  const line = (values: number[]) => values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(Math.min(Math.max(Math.round(((e.clientX - box.left - PAD.left) / w) * 30), 0), 30));
  }

  const name = (month: string) => monthName(month, "short");
  const label = `Spending added up day by day for each month from ${monthName(lines[0]?.month ?? thisMonth)} to ${monthName(months[months.length - 1])}${
    current ? `; ${monthName(current.month)} so far: ${money(current.total)}` : ""}.`;
  const atHover = hover === null ? [] : [...lines].reverse().filter((l) => hover < l.totals.length);
  // Draw the picked month last so it sits on top.
  const order = [...lines].sort((a, b) => Number(a.month === picked) - Number(b.month === picked) || Number(a.current) - Number(b.current));

  return (
    <div className="pace">
      <div className="pace-plot" ref={plot}>
        {size.w > 0 && (
          <svg width={size.w} height={size.h} role="img" aria-label={label}
               onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
            <MoneyGrid max={max} step={step} w={w} y={y} />
            {[0, 7, 14, 21, 28].map((d) => (
              <text key={d} x={x(d)} y={PAD.top + h + 17} textAnchor={d === 0 ? "start" : "middle"}>{d === 0 ? "Day 1" : d + 1}</text>
            ))}
            {current && <polygon className="pace-area" points={`${x(0)},${y(0)} ${line(current.totals)} ${x(current.totals.length - 1)},${y(0)}`} />}
            {order.map((l) => l.current ? (
              <g key={`${l.month}-${size.w}`} style={picked ? { opacity: 0.35 } : undefined} className="pace-current">
                <polyline className="pace-halo" points={line(l.totals)} />
                <polyline className="pace-now thick" pathLength={1} points={line(l.totals)} />
              </g>
            ) : (
              <polyline key={l.month} className={`pace-month${picked === l.month ? " picked" : ""}`} points={line(l.totals)}
                        style={{ stroke: l.color, opacity: picked ? (picked === l.month ? 1 : 0.1) : l.fade }} />
            ))}
            {current && (() => {
              const cx = x(current.totals.length - 1), cy = y(current.total);
              const right = cx < PAD.left + w - 70; // name to the right of the dot, unless it's near the edge
              return (
                <g className="pace-today">
                  <circle className="pace-pulse" cx={cx} cy={cy} r={5} />
                  <circle className="pace-dot" cx={cx} cy={cy} r={5.5} />
                  <text className="pace-today-label" x={right ? cx + 10 : cx - 10} y={cy - 8} textAnchor={right ? "start" : "end"}>
                    {name(current.month)} · {moneyShort(current.total)}
                  </text>
                </g>
              );
            })()}
            {hover !== null && (
              <g className="pace-hover">
                <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + h} />
                {atHover.map((l) => (
                  <circle key={l.month} className="pace-dot" style={{ fill: l.color }} cx={x(hover)} cy={y(l.totals[hover])} r={l.current ? 4.5 : 3} />
                ))}
              </g>
            )}
          </svg>
        )}
        {hover !== null && atHover.length > 0 && (
          <div className="pace-tip" style={{ left: Math.min(Math.max(x(hover), 70), size.w - 70) }}>
            <div className="faint">By day {hover + 1}</div>
            {atHover.map((l) => (
              <div key={l.month} className="pace-tip-row">
                <span><i className="pace-tip-dot" style={{ background: l.color }} aria-hidden="true" />{name(l.month)}</span>{l.current || picked === l.month ? <strong>{money(l.totals[hover])}</strong> : <span>{money(l.totals[hover])}</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="pace-key">
        {current && <div><div className="now num">{money(current.total)}</div>so far in {monthName(current.month, "long").split(" ")[0]}</div>}
        <ul className="pace-months" aria-label="Months" onPointerLeave={() => setPicked(null)}>
          {[...lines].reverse().map((l) => (
            <li key={l.month} className={picked === l.month ? "picked" : ""}
                onPointerEnter={() => setPicked(l.current ? null : l.month)} onClick={() => setPicked(picked === l.month || l.current ? null : l.month)}>
              <i className={l.current ? "current" : ""} style={{ borderTopColor: l.color, opacity: l.current || picked === l.month ? 1 : l.fade }} aria-hidden="true" />
              <span>{name(l.month)}</span>
              <span className="num">{money(l.total)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
