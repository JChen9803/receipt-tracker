import {
  type Icon, IconAlertCircle, IconArrowDownRight, IconArrowUpRight, IconChevronLeft, IconChevronRight, IconCircleCheck, IconReceipt, IconScale,
  IconSearch, IconWallet,
} from "@tabler/icons-react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { Receipt, SummaryRow } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { useApp } from "../appState.tsx";
import { BillsToggle, useIncludeBills } from "../bills.tsx";
import { AddReceiptButtons } from "../components/AddReceipt.tsx";
import { type MonthBar, MonthlyBars, RankedBars } from "../components/Charts.tsx";
import { ReceiptRows } from "../components/ReceiptRows.tsx";
import {
  addMonths, currentMonth, isMonth, money, monthName, monthRange, monthlySeries, percentChange,
} from "../format.ts";
import { useCountUp, useMonthDirection } from "../motion.ts";
import { useAsync } from "../useAsync.ts";

interface MonthTotals { spent: number; count: number; average: number }

interface DashboardData {
  current: MonthTotals;
  previous: MonthTotals;
  trend: MonthBar[];
  categories: SummaryRow[];
  recent: Receipt[];
}

/** Spending for one month, from the month summary (receipts with a date and total). */
function totalsFor(rows: SummaryRow[], month: string): MonthTotals {
  const row = rows.find((r) => r.label === month);
  const spent = row?.total ?? 0, count = row?.count ?? 0;
  return { spent, count, average: count ? spent / count : 0 };
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { version, reviewCount } = useApp();
  const [bills] = useIncludeBills();
  const thisMonth = currentMonth();
  const month = isMonth(params.get("month")) ? params.get("month")! : thisMonth;
  const prevMonth = addMonths(month, -1);

  const { data, error } = useAsync<DashboardData>(async () => {
    const trendStart = monthRange(addMonths(month, -5)).start;
    const [byMonth, categories, recent] = await Promise.all([
      api.summary("month", { start: trendStart, end: monthRange(month).end }, bills),
      api.summary("category", monthRange(month), bills),
      api.listReceipts({ limit: 5 }),
    ]);
    return {
      current: totalsFor(byMonth, month),
      previous: totalsFor(byMonth, prevMonth),
      trend: monthlySeries(addMonths(month, -5), 6, byMonth),
      categories,
      recent,
    };
  }, [month, version, bills]);

  const setMonth = (m: string) => setParams(m === thisMonth ? {} : { month: m });
  const spent = data?.current.spent ?? 0;
  const prevSpent = data?.previous.spent ?? 0;
  const average = data?.current.average ?? 0;
  const spentChange = percentChange(spent, prevSpent);
  const avgChange = data ? percentChange(average, data.previous.average) : null;
  const prevName = monthName(prevMonth, "short");
  const direction = useMonthDirection(month);
  const shownSpent = useCountUp(spent);
  const shownCount = useCountUp(data?.current.count ?? 0);
  const shownAverage = useCountUp(average);

  const monthSwitch = (
    <div className="month-switch">
      <button type="button" className="icon-btn plain" aria-label="Previous month" onClick={() => setMonth(prevMonth)}>
        <IconChevronLeft size={16} />
      </button>
      <span className="month-label">
        <span key={month} className={direction ? `slide-${direction}` : undefined}>{monthName(month)}</span>
      </span>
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
          <div className="head-actions">
            <div className="head-buttons">
              <button type="button" className="icon-btn" aria-label="Search receipts" onClick={() => navigate("/receipts?focus=search")}>
                <IconSearch size={17} />
              </button>
              <AddReceiptButtons />
            </div>
            <BillsToggle />
          </div>
        </div>

        <div className="stack">
          <section className="stats" aria-label="This month">
            <div className="stat">
              <StatTop label={bills ? "Spent" : "Spent, without bills"} icon={IconWallet} tint="blue" />
              <div className="value num">{money(shownSpent)}</div>
              <Delta change={spentChange} versus={prevName} upIsBad />
            </div>
            <div className="stat">
              <StatTop label="Receipts" icon={IconReceipt} tint="violet" />
              <div className="value num">{data ? Math.round(shownCount) : "–"}</div>
              <div className="delta">in {monthName(month, "short")}</div>
            </div>
            <div className="stat">
              <StatTop label="Average" icon={IconScale} tint="aqua" />
              <div className="value num">{money(shownAverage)}</div>
              <Delta change={avgChange} versus={prevName} upIsBad />
            </div>
            <Link className={`stat${reviewCount ? " warn" : ""}`} to="/receipts?status=needs_review">
              <StatTop label="To review" icon={reviewCount ? IconAlertCircle : IconCircleCheck} tint={reviewCount ? "warn" : "ok"} />
              <div key={reviewCount} className="value num pop">{reviewCount}</div>
              <div className="delta">{reviewCount ? "Review now →" : "All caught up"}</div>
            </Link>
          </section>

          <div className="grid-2">
            <section className="card fill-card">
              <div className="card-head"><h2>Monthly spending</h2><span className="faint">Last 6 months</span></div>
              {data && <MonthlyBars rows={data.trend} highlight={month} onSelect={setMonth} />}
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
            <div className="headline num">{money(shownSpent)}</div>
            <p className="muted">
              {prevSpent > 0
                ? `${money(Math.abs(spent - prevSpent))} ${spent >= prevSpent ? "more" : "less"} than ${monthName(prevMonth, "short")}`
                : `${data?.current.count ?? 0} receipts`}
            </p>
          </div>

          <AddReceiptButtons large />
          <BillsToggle />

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

function StatTop({ label, icon: Icon, tint }: { label: string; icon: Icon; tint: "blue" | "violet" | "aqua" | "warn" | "ok" }) {
  return (
    <div className="stat-top">
      <span className="label">{label}</span>
      <span className={`stat-icon ${tint}`} aria-hidden="true"><Icon size={14} /></span>
    </div>
  );
}
