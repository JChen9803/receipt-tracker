import { useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { Receipt, SummaryRow } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { useApp } from "../appState.tsx";
import { BillsToggle, useIncludeBills } from "../bills.tsx";
import { CategoryTile, categoryColor } from "../categories.tsx";
import { type MonthBar, MonthlyBars, RankedBars, useReorder } from "../components/Charts.tsx";
import { PaceChart } from "../components/PaceChart.tsx";
import { ReceiptRows } from "../components/ReceiptRows.tsx";
import { addMonths, currentMonth, money, monthName, monthRange, monthlySeries, todayIso } from "../format.ts";
import { useAsync } from "../useAsync.ts";

const RANGES = [
  { key: "1", label: "1 Month", months: 1 },
  { key: "3", label: "3 Months", months: 3 },
  { key: "6", label: "6 Months", months: 6 },
  { key: "12", label: "12 Months", months: 12 },
] as const;

interface InsightsData {
  trend: MonthBar[];
  categories: SummaryRow[];
  merchants: SummaryRow[];
  /** Spending per category in the same number of months just before the range. */
  previous: SummaryRow[];
  /** Spending per merchant in those earlier months. */
  previousMerchants: SummaryRow[];
  biggest: Receipt[];
  items: SummaryRow[];
  /** Spending per day in the range and in the period before it, for the pace chart (1 and 3 months only). */
  days: SummaryRow[];
  previousDays: SummaryRow[];
}

export default function InsightsPage() {
  const [params, setParams] = useSearchParams();
  const { version } = useApp();
  const [bills] = useIncludeBills();
  const navigate = useNavigate();
  const range = RANGES.find((r) => r.key === params.get("range")) ?? RANGES[0];
  const end = currentMonth();
  const startMonth = addMonths(end, -(range.months - 1));
  const span = { start: monthRange(startMonth).start, end: monthRange(end).end };
  const before = { start: monthRange(addMonths(startMonth, -range.months)).start, end: monthRange(addMonths(startMonth, -1)).end };
  // Short ranges show the spending pace instead of a few lonely monthly bars.
  const pace = range.months <= 3;

  const { data, error } = useAsync<InsightsData>(async () => {
    const [byMonth, categories, merchants, previous, previousMerchants, biggest, items, days, previousDays] = await Promise.all([
      api.summary("month", span, bills), api.summary("category", span, bills), api.summary("merchant", span, bills),
      api.summary("category", before, bills), api.summary("merchant", before, bills),
      // Rent and utilities come every month, so they're never "one-time", whatever the bills toggle says.
      api.listReceipts({ ...span, sort: "highest", limit: 5 }, false),
      api.summary("item", span, bills),
      pace ? api.summary("day", span, bills) : [],
      pace ? api.summary("day", before, bills) : [],
    ]);
    return { trend: monthlySeries(startMonth, range.months, byMonth), categories, merchants, previous, previousMerchants, biggest, items, days, previousDays };
  }, [range.key, version, bills]);

  const total = data?.trend.reduce((s, m) => s + m.total, 0) ?? 0;
  const activeMonths = data?.trend.filter((m) => m.total > 0).length ?? 0;
  const oneMonth = range.months === 1;
  const daysSoFar = Number(todayIso().slice(8, 10));

  return (
    <>
      <div className="page-head">
        <h1>Insights</h1>
        <span className="spacer" />
        <BillsToggle />
        <div className="chips" role="group" aria-label="Time Range">
          {RANGES.map((r) => (
            <button key={r.key} type="button" className={`chip${r.key === range.key ? " active" : ""}`} aria-pressed={r.key === range.key}
                    onClick={() => setParams(r.key === RANGES[0].key ? {} : { range: r.key })}>{r.label}</button>
          ))}
        </div>
      </div>

      {error && <div className="flash error" role="alert">Couldn't load insights: {error}</div>}

      <div className="stack">
        <section className="stats" aria-label="Summary">
          <div className="stat"><div className="label">Total</div><div className="value num">{money(total)}</div><div className="delta">{oneMonth ? "this month" : `last ${range.months} months`}</div></div>
          {oneMonth
            ? <div className="stat"><div className="label">Per Day</div><div className="value num">{money(total / daysSoFar)}</div><div className="delta">average so far this month</div></div>
            : <div className="stat"><div className="label">Per Month</div><div className="value num">{money(activeMonths ? total / activeMonths : 0)}</div><div className="delta">average of months with receipts</div></div>}
          <div className="stat"><div className="label">Top Category</div><div className="value" style={{ fontSize: 18 }}>{data?.categories[0]?.label ?? "–"}</div><div className="delta">{data?.categories[0] ? money(data.categories[0].total) : "no data"}</div></div>
          <div className="stat"><div className="label">Top Merchant</div><div className="value row-title" style={{ fontSize: 18 }}>{data?.merchants[0]?.label ?? "–"}</div><div className="delta">{data?.merchants[0] ? `${data.merchants[0].count} ${data.merchants[0].count === 1 ? "visit" : "visits"}` : "no data"}</div></div>
        </section>

        <div className="grid-chart">
          <section className="card fill-card">
            <div className="card-head"><h2>{pace ? "Spending Pace" : "Spending by Month"}</h2></div>
            {data && (pace
              ? <PaceChart now={data.days} then={data.previousDays} range={span} before={before} today={todayIso()}
                           ticks={oneMonth ? "weeks" : "months"}
                           names={oneMonth
                             ? { now: "This Month", then: monthName(addMonths(end, -1), "long").split(" ")[0], thenText: monthName(addMonths(end, -1), "long").split(" ")[0], soFar: "so far this month" }
                             : { now: `These ${range.months} Months`, then: `Previous ${range.months} Months`, thenText: `the previous ${range.months} months`, soFar: `so far in these ${range.months} months` }} />
              : <MonthlyBars rows={data.trend} highlight={end} onSelect={(m) => navigate(m === end ? "/" : `/?month=${m}`)} />)}
          </section>
          <section className="card">
            <div className="card-head"><h2>{oneMonth ? "vs Last Month" : `vs Previous ${range.months} Months`}</h2></div>
            {data && <Comparison current={data.categories} previous={data.previous} />}
          </section>
        </div>

        <div className="grid-2">
          <section className="card">
            <div className="card-head"><h2>By Category</h2></div>
            {data && <RankedBars rows={data.categories} />}
          </section>
          <TopMerchants rows={data?.merchants} previous={data?.previousMerchants} />
        </div>

        <div className="grid-2">
          <section className="card">
            <div className="card-head"><h2>Biggest One-Time Purchases</h2></div>
            {data && (data.biggest.length ? <ReceiptRows receipts={data.biggest} /> : <p className="empty">Nothing to show yet.</p>)}
          </section>
          <section className="card">
            <div className="card-head"><h2>Most Frequent Purchases</h2></div>
            {data && <FrequentItems rows={data.items} />}
          </section>
        </div>
        <p className="faint">Only receipts with a date and total are counted{bills ? "" : ", and bills (rent and utilities) are left out"}.{bills ? " Rent and utilities are never counted as one-time purchases." : ""}{pace ? " The dashed line is the same days in the period before." : " Click a month to open it on the Dashboard."}</p>
      </div>
    </>
  );
}

/** The range's total against the same number of months before it, and how each category changed, biggest change first. */
function Comparison({ current, previous }: { current: SummaryRow[]; previous: SummaryRow[] }) {
  const sum = (rows: SummaryRow[]) => rows.reduce((s, r) => s + r.total, 0);
  const now = sum(current);
  const then = sum(previous);
  if (!then) return <p className="empty">No receipts in the months before this to compare with.</p>;
  const change = (now - then) / then;
  const was = new Map(previous.map((r) => [r.label, r.total]));
  const labels = new Set([...current.map((r) => r.label), ...previous.map((r) => r.label)]);
  const moves = [...labels]
    .map((label) => ({ label, diff: (current.find((r) => r.label === label)?.total ?? 0) - (was.get(label) ?? 0) }))
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.label.localeCompare(b.label));
  // Spending more is shown as bad (red), less as good (green).
  const tone = (diff: number) => ({ color: diff > 0 ? "var(--danger)" : "var(--success)" });
  return (
    <div className="compare">
      <div className="compare-total">
        <span className="value num" style={Math.abs(change) < 0.005 ? undefined : tone(change)}>
          {change > 0 ? "+" : change < 0 ? "−" : ""}{Math.abs(Math.round(change * 100))}%
        </span>
        <span className="muted num">{money(now)} vs {money(then)}</span>
      </div>
      <div className="compare-rows">
        {moves.map((m) => (
          <div key={m.label} className="compare-row">
            <span><CategoryTile category={m.label} size={22} /><span className="row-title">{m.label}</span></span>
            {Math.abs(m.diff) < 0.01 ? <span className="muted">Same</span>
              : <span className="num" style={tone(m.diff)}>{m.diff > 0 ? "▲" : "▼"} {money(Math.abs(m.diff))}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The 5 line items on the most receipts: how many times, how many days apart and where they're usually bought, and their
 * latest price against the first one in the range. An item opens the receipts that have it.
 */
function FrequentItems({ rows }: { rows: SummaryRow[] }) {
  if (!rows.length) return <p className="empty">No line items yet. They come from the receipts you scan.</p>;
  const shown = rows.slice(0, 5);
  const most = shown[0].count;
  return (
    <div className="hbars merchants">
      {shown.map((r, i) => {
        const about = [r.everyDays ? `every ${r.everyDays} ${r.everyDays === 1 ? "day" : "days"}` : null, r.merchant ? `mostly ${r.merchant}` : null]
          .filter(Boolean).join(" · ");
        const first = r.firstPrice ?? null;
        const last = r.lastPrice ?? null;
        const moved = first !== null && last !== null && Math.abs(last - first) >= 0.01;
        return (
          <Link key={r.label} className="merchant-row" to={`/receipts?q=${encodeURIComponent(r.label)}`} title={`See receipts with ${r.label}`}>
            <span className="count-tile num">{r.count}×</span>
            <span className="merchant-main">
              <span className="row-title">{r.label}</span>
              {about && <span className="row-sub">{about}</span>}
              <span className="hbar-track">
                <span className="hbar-fill" style={{ width: `${(r.count / most) * 100}%`, background: "var(--accent)", animationDelay: `${i * 50}ms` }} />
              </span>
            </span>
            <span className="merchant-side">
              {last !== null && <span className="num" title="Latest price">{money(last)}</span>}
              {moved ? (
                // A higher price is shown as bad (red), a lower one as good (green).
                <span className="merchant-change num" style={{ color: last! > first! ? "var(--danger)" : "var(--success)" }}>
                  {last! > first! ? "▲" : "▼"} was {money(first!)}
                </span>
              ) : first !== null && r.count > 1 ? <span className="merchant-change">Steady</span> : null}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

/**
 * Merchants ranked by money spent or by visits, each with its category's icon, visits and average per visit, and the
 * change in spending against the same number of months before. A merchant opens the receipts from it.
 */
function TopMerchants({ rows, previous }: { rows?: SummaryRow[]; previous?: SummaryRow[] }) {
  const [by, setBy] = useState<"spent" | "visits">("spent");
  const sorted = [...(rows ?? [])]
    .sort(by === "visits" ? (a, b) => b.count - a.count || b.total - a.total : () => 0)
    .slice(0, 5);
  const list = useRef<HTMLDivElement>(null);
  useReorder(list, sorted.map((r) => r.label).join() + by);
  const value = (r: SummaryRow) => (by === "visits" ? r.count : r.total);
  const most = Math.max(...sorted.map(value), 1);
  const was = new Map((previous ?? []).map((r) => [r.label, r.total]));
  return (
    <section className="card">
      <div className="card-head">
        <h2>Top Merchants</h2>
        <div className="chips" role="group" aria-label="Rank Merchants By">
          {(["spent", "visits"] as const).map((k) => (
            <button key={k} type="button" className={`chip${by === k ? " active" : ""}`} aria-pressed={by === k} onClick={() => setBy(k)}>
              {k === "spent" ? "Spent" : "Visits"}
            </button>
          ))}
        </div>
      </div>
      {rows && !rows.length && <p className="empty">Nothing to show yet.</p>}
      <div ref={list} className="hbars merchants">
        {sorted.map((r, i) => {
          const category = r.category ?? "Other";
          const before = was.get(r.label);
          const change = before ? (r.total - before) / before : null;
          const body = (
            <>
              <CategoryTile category={category} size={28} />
              <span className="merchant-main">
                <span className="row-title">{r.label}</span>
                <span className="row-sub">{r.count} {r.count === 1 ? "visit" : "visits"} · {money(r.total / r.count)} avg</span>
                <span className="hbar-track">
                  <span className="hbar-fill" style={{ width: `${(value(r) / most) * 100}%`, background: categoryColor(category), animationDelay: `${i * 50}ms` }} />
                </span>
              </span>
              <span className="merchant-side">
                <span className="num">{money(r.total)}</span>
                {previous && (
                  before === undefined ? <span className="merchant-change">New</span>
                    : Math.abs(change!) < 0.005 ? <span className="merchant-change">Same</span>
                    : <span className="merchant-change num" style={{ color: change! > 0 ? "var(--danger)" : "var(--success)" }}>
                        {change! > 0 ? "▲" : "▼"} {Math.abs(Math.round(change! * 100))}%
                      </span>
                )}
              </span>
            </>
          );
          return r.label === "Unknown" ? (
            <div key={r.label} data-rank={r.label} className="merchant-row">{body}</div>
          ) : (
            <Link key={r.label} data-rank={r.label} className="merchant-row" to={`/receipts?q=${encodeURIComponent(r.label)}`}
                  title={`See receipts from ${r.label}`}>{body}</Link>
          );
        })}
      </div>
    </section>
  );
}
