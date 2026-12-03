import {
  IconAlertCircle, IconArrowDownRight, IconArrowUpRight, IconChevronLeft, IconChevronRight, IconSearch,
} from "@tabler/icons-react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { Receipt, SummaryRow } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { useApp } from "../appState.tsx";
import { AddReceiptButtons } from "../components/AddReceipt.tsx";
import { MonthlyBars, RankedBars } from "../components/Charts.tsx";
import { ReceiptRows } from "../components/ReceiptRows.tsx";
import {
  addMonths, currentMonth, isMonth, money, monthName, monthRange, percentChange,
} from "../format.ts";
import { useAsync } from "../useAsync.ts";

interface DashboardData {
  month: Receipt[];
  previous: Receipt[];
  trend: { label: string; short: string; total: number }[];
  categories: SummaryRow[];
  recent: Receipt[];
}

const spentOf = (receipts: Receipt[]) => receipts.reduce((sum, r) => sum + (r.total ?? 0), 0);
const averageOf = (receipts: Receipt[]) => {
  const totals = receipts.flatMap((r) => (r.total === null ? [] : [r.total]));
  return totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : 0;
};

export default function Dashboard() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { version, reviewCount } = useApp();
  const thisMonth = currentMonth();
  const month = isMonth(params.get("month")) ? params.get("month")! : thisMonth;
  const prevMonth = addMonths(month, -1);

  const { data, error } = useAsync<DashboardData>(async () => {
    const trendStart = monthRange(addMonths(month, -5)).start;
    const [inMonth, inPrevious, byMonth, categories, recent] = await Promise.all([
      api.listReceipts(monthRange(month)),
      api.listReceipts(monthRange(prevMonth)),
      api.summary("month", { start: trendStart, end: monthRange(month).end }),
      api.summary("category", monthRange(month)),
      api.listReceipts({ limit: 5 }),
    ]);
    const totals = new Map(byMonth.map((r) => [r.label, r.total]));
    const trend = Array.from({ length: 6 }, (_, i) => {
      const m = addMonths(month, i - 5);
      return { label: m, short: monthName(m, "short"), total: totals.get(m) ?? 0 };
    });
    return { month: inMonth, previous: inPrevious, trend, categories, recent };
  }, [month, version]);

  const setMonth = (m: string) => setParams(m === thisMonth ? {} : { month: m });
  const spent = data ? spentOf(data.month) : 0;
  const prevSpent = data ? spentOf(data.previous) : 0;
  const average = data ? averageOf(data.month) : 0;
  const spentChange = percentChange(spent, prevSpent);
  const avgChange = data ? percentChange(average, averageOf(data.previous)) : null;
  const prevName = monthName(prevMonth, "short");

  const monthSwitch = (
    <div className="month-switch">
      <button type="button" className="icon-btn plain" aria-label="Previous month" onClick={() => setMonth(prevMonth)}>
        <IconChevronLeft size={16} />
      </button>
      <span>{monthName(month)}</span>
      <button type="button" className="icon-btn plain" aria-label="Next month" disabled={month >= thisMonth}
              style={{ visibility: month >= thisMonth ? "hidden" : "visible" }} onClick={() => setMonth(addMonths(month, 1))}>
        <IconChevronRight size={16} />
      </button>
    </div>
  );

  if (error) return <div className="flash error" role="alert">Couldn't load your receipts: {error}</div>;

  return (
    <>
      {/* ---------- desktop ---------- */}
      <div className="desktop-only">
        <div className="page-head">
          <div>
            <h1>Dashboard</h1>
            {monthSwitch}
          </div>
          <span className="spacer" />
          <button type="button" className="icon-btn" aria-label="Search receipts" onClick={() => navigate("/receipts?focus=search")}>
            <IconSearch size={17} />
          </button>
          <AddReceiptButtons />
        </div>

        <div className="stack">
          <section className="stats" aria-label="This month">
            <div className="stat">
              <div className="label">Spent</div>
              <div className="value num">{money(spent)}</div>
              <Delta change={spentChange} versus={prevName} upIsBad />
            </div>
            <div className="stat">
              <div className="label">Receipts</div>
              <div className="value num">{data?.month.length ?? "–"}</div>
              <div className="delta">in {monthName(month, "short")}</div>
            </div>
            <div className="stat">
              <div className="label">Average</div>
              <div className="value num">{money(average)}</div>
              <Delta change={avgChange} versus={prevName} upIsBad />
            </div>
            <Link className={`stat${reviewCount ? " warn" : ""}`} to="/receipts?status=needs_review">
              <div className="label">To review</div>
              <div className="value num">{reviewCount}</div>
              <div className="delta">{reviewCount ? "Review now →" : "All caught up"}</div>
            </Link>
          </section>

          <div className="grid-2">
            <section className="card">
              <div className="card-head"><h2>Monthly spending</h2><span className="faint">Last 6 months</span></div>
              {data && <MonthlyBars rows={data.trend} highlight={month} />}
            </section>
            <section className="card">
              <div className="card-head"><h2>By category</h2><span className="faint">{monthName(month, "short")}</span></div>
              {data && <RankedBars rows={data.categories} limit={6} />}
            </section>
          </div>

          <section className="card">
            <div className="card-head"><h2>Recent receipts</h2><Link to="/receipts">View all</Link></div>
            {data && (data.recent.length
              ? <ReceiptRows receipts={data.recent} />
              : <p className="empty">Add your first receipt: drop a photo anywhere on this page, or use Add receipt.</p>)}
          </section>
        </div>
      </div>

      {/* ---------- phone home ---------- */}
      <div className="phone-only">
        <div className="stack">
          <div>
            {monthSwitch}
            <div className="headline num">{money(spent)}</div>
            <p className="muted">
              {prevSpent > 0
                ? `${money(Math.abs(spent - prevSpent))} ${spent >= prevSpent ? "more" : "less"} than ${monthName(prevMonth, "short")}`
                : `${data?.month.length ?? 0} receipts`}
            </p>
          </div>

          <AddReceiptButtons large />

          {reviewCount > 0 && (
            <Link className="banner" to="/receipts?status=needs_review">
              <IconAlertCircle size={18} aria-hidden="true" />
              {reviewCount === 1 ? "1 receipt needs a quick check" : `${reviewCount} receipts need a quick check`}
              <IconChevronRight className="end" size={16} aria-hidden="true" />
            </Link>
          )}

          <section>
            <div className="card-head"><h2>Top categories</h2></div>
            {data && <RankedBars rows={data.categories} limit={3} />}
          </section>

          <section>
            <div className="card-head"><h2>Recent</h2><Link to="/receipts">View all</Link></div>
            {data && (data.recent.length
              ? <ReceiptRows receipts={data.recent.slice(0, 4)} />
              : <p className="empty">No receipts yet. Scan one to get started.</p>)}
          </section>
        </div>
      </div>
    </>
  );
}

function Delta({ change, versus, upIsBad = false }: { change: number | null; versus: string; upIsBad?: boolean }) {
  if (change === null) return <div className="delta">No data for {versus}</div>;
  const Icon = change >= 0 ? IconArrowUpRight : IconArrowDownRight;
  const bad = upIsBad ? change > 0 : change < 0;
  return (
    <div className="delta" style={change === 0 ? undefined : { color: bad ? "var(--danger)" : "var(--success)" }}>
      <Icon size={13} aria-hidden="true" />{Math.abs(change)}% vs {versus}
    </div>
  );
}
