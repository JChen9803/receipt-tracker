import {
  type Icon, IconAlertCircle, IconArrowDownRight, IconArrowUpRight, IconChevronDown, IconChevronLeft, IconChevronRight, IconCircleCheck, IconReceipt, IconScale,
  IconSearch, IconWallet,
} from "@tabler/icons-react";
import { useState } from "react";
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
  categories: SummaryRow[];
  /** All of the selected month's receipts, newest first. */
  receipts: Receipt[];
}

/**
 * The last month of the chart's six, moved just enough to show `month`: unchanged if it's already in view,
 * otherwise slid so it's at the nearer edge. Never past `latest` (this month).
 */
function fitWindow(end: string, month: string, latest: string): string {
  if (month > end) end = month;
  else if (month < addMonths(end, -5)) end = addMonths(month, 5);
  return end > latest ? latest : end;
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
    const [byMonth, categories, receipts] = await Promise.all([
      api.summary("month", { start: monthRange(prevMonth).start, end: monthRange(month).end }, bills),
      api.summary("category", monthRange(month), bills),
      api.listReceipts({ ...monthRange(month), limit: 500 }), // a month is a few dozen; the card shows 5 until "Show all"
    ]);
    return { current: totalsFor(byMonth, month), previous: totalsFor(byMonth, prevMonth), categories, receipts };
  }, [month, version, bills]);

  // The chart's six months. Clicking a bar or its arrows doesn't move the selection out of view; only when the
  // selected month changes (month switch, a link) does the window follow, and then only as far as it needs to.
  const [chart, setChart] = useState(() => ({ end: fitWindow(thisMonth, month, thisMonth), month }));
  const chartEnd = chart.month === month ? chart.end : fitWindow(chart.end, month, thisMonth);
  if (chart.month !== month) setChart({ end: chartEnd, month });
  const chartStart = addMonths(chartEnd, -5);
  const scrollChart = (by: number) => setChart({ end: addMonths(chartEnd, by), month });
  const { data: trend } = useAsync<MonthBar[]>(async () => {
    const rows = await api.summary("month", { start: monthRange(chartStart).start, end: monthRange(chartEnd).end }, bills);
    return monthlySeries(chartStart, 6, rows);
  }, [chartEnd, version, bills]);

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
      <button type="button" className="icon-btn plain" aria-label="Previous Month" onClick={() => setMonth(prevMonth)}>
        <IconChevronLeft size={16} />
      </button>
      <span className="month-label">
        <span key={month} className={direction ? `slide-${direction}` : undefined}>{monthName(month)}</span>
      </span>
      <button type="button" className="icon-btn plain" aria-label="Next Month" disabled={month >= thisMonth}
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
              <button type="button" className="icon-btn" aria-label="Search Receipts" onClick={() => navigate("/receipts?focus=search")}>
                <IconSearch size={17} />
              </button>
              <AddReceiptButtons />
            </div>
            <BillsToggle />
          </div>
        </div>

        <div className="stack">
          <section className="stats" aria-label="This Month">
            <div className="stat">
              <StatTop label={bills ? "Spent" : "Spent (No Bills)"} icon={IconWallet} tint="blue" />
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
              <StatTop label="To Review" icon={reviewCount ? IconAlertCircle : IconCircleCheck} tint={reviewCount ? "warn" : "ok"} />
              <div key={reviewCount} className="value num pop">{reviewCount}</div>
              <div className="delta">{reviewCount ? "Review Now →" : "All caught up"}</div>
            </Link>
          </section>

          <div className="grid-2">
            <section className="card fill-card">
              <div className="card-head">
                <h2>Monthly Spending</h2>
                <div className="chart-nav">
                  <button type="button" className="icon-btn plain" aria-label="Show Earlier Months" onClick={() => scrollChart(-1)}>
                    <IconChevronLeft size={15} />
                  </button>
                  <span className="faint">{monthName(chartStart, "short")} – {monthName(chartEnd, "short")}</span>
                  <button type="button" className="icon-btn plain" aria-label="Show Later Months" disabled={chartEnd >= thisMonth}
                          onClick={() => scrollChart(1)}>
                    <IconChevronRight size={15} />
                  </button>
                </div>
              </div>
              {trend && <MonthlyBars rows={trend} highlight={month} onSelect={setMonth} />}
            </section>
            <section className="card">
              <div className="card-head"><h2>By Category</h2><span className="faint">{monthName(month, "short")}</span></div>
              {data && <RankedBars rows={data.categories} limit={6} />}
            </section>
          </div>

          <section className="card">
            <div className="card-head">
              <h2>{receiptsTitle(month, thisMonth)}</h2>
              <Link to="/receipts">View All Receipts</Link>
            </div>
            {data && <MonthReceipts key={month} receipts={data.receipts} preview={5}
                                    empty={noReceipts(month, thisMonth, "drop a photo anywhere on this page, or use Add receipt")} />}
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
            <div className="card-head"><h2>Top Categories</h2></div>
            {data && <RankedBars rows={data.categories} limit={3} />}
          </section>

          <section>
            <div className="card-head">
              <h2>{receiptsTitle(month, thisMonth)}</h2>
              <Link to="/receipts">View All Receipts</Link>
            </div>
            {data && <MonthReceipts key={month} receipts={data.receipts} preview={4}
                                    empty={noReceipts(month, thisMonth, "scan one to get started")} />}
          </section>
        </div>
      </div>
    </>
  );
}

/** "This Month's Receipts", or "November 2026 Receipts" for another month. */
function receiptsTitle(month: string, thisMonth: string): string {
  return month === thisMonth ? "This Month's Receipts" : `${monthName(month)} Receipts`;
}

/** The month's newest few receipts, and a button that shows the rest of them (or hides them again). */
function MonthReceipts({ receipts, preview, empty }: { receipts: Receipt[]; preview: number; empty: string }) {
  const [all, setAll] = useState(false);
  if (!receipts.length) return <p className="empty">{empty}</p>;
  const more = receipts.length - preview;
  return (
    <>
      <ReceiptRows receipts={all ? receipts : receipts.slice(0, preview)} />
      {more > 0 && (
        <button type="button" className="show-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show Fewer" : `Show All ${receipts.length} Receipts`}
          <IconChevronDown size={15} aria-hidden="true" />
        </button>
      )}
    </>
  );
}

/** Empty receipts card: this month invites you to add one; past months just say so. */
function noReceipts(month: string, thisMonth: string, hint: string): string {
  return month === thisMonth ? `No receipts this month yet. To add one, ${hint}.` : `No receipts in ${monthName(month)}.`;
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
