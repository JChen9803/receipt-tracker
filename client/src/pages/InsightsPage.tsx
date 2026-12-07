import { useNavigate, useSearchParams } from "react-router";
import type { SummaryRow } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { useApp } from "../appState.tsx";
import { BillsToggle, useIncludeBills } from "../bills.tsx";
import { type MonthBar, MonthlyBars, RankedBars } from "../components/Charts.tsx";
import { addMonths, currentMonth, money, monthRange, monthlySeries } from "../format.ts";
import { useAsync } from "../useAsync.ts";

const RANGES = [
  { key: "3", label: "3 Months", months: 3 },
  { key: "6", label: "6 Months", months: 6 },
  { key: "12", label: "12 Months", months: 12 },
] as const;

interface InsightsData {
  trend: MonthBar[];
  categories: SummaryRow[];
  merchants: SummaryRow[];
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

  const { data, error } = useAsync<InsightsData>(async () => {
    const [byMonth, categories, merchants] = await Promise.all([
      api.summary("month", span, bills), api.summary("category", span, bills), api.summary("merchant", span, bills),
    ]);
    return { trend: monthlySeries(startMonth, range.months, byMonth), categories, merchants };
  }, [range.key, version, bills]);

  const total = data?.trend.reduce((s, m) => s + m.total, 0) ?? 0;
  const activeMonths = data?.trend.filter((m) => m.total > 0).length ?? 0;

  return (
    <>
      <div className="page-head">
        <h1>Insights</h1>
        <span className="spacer" />
        <BillsToggle />
        <div className="chips" role="group" aria-label="Time Range">
          {RANGES.map((r) => (
            <button key={r.key} type="button" className={`chip${r.key === range.key ? " active" : ""}`} aria-pressed={r.key === range.key}
                    onClick={() => setParams(r.key === "3" ? {} : { range: r.key })}>{r.label}</button>
          ))}
        </div>
      </div>

      {error && <div className="flash error" role="alert">Couldn't load insights: {error}</div>}

      <div className="stack">
        <section className="stats" aria-label="Summary">
          <div className="stat"><div className="label">Total</div><div className="value num">{money(total)}</div><div className="delta">last {range.months} months</div></div>
          <div className="stat"><div className="label">Per Month</div><div className="value num">{money(activeMonths ? total / activeMonths : 0)}</div><div className="delta">average of months with receipts</div></div>
          <div className="stat"><div className="label">Top Category</div><div className="value" style={{ fontSize: 18 }}>{data?.categories[0]?.label ?? "–"}</div><div className="delta">{data?.categories[0] ? money(data.categories[0].total) : "no data"}</div></div>
          <div className="stat"><div className="label">Top Merchant</div><div className="value row-title" style={{ fontSize: 18 }}>{data?.merchants[0]?.label ?? "–"}</div><div className="delta">{data?.merchants[0] ? `${data.merchants[0].count} receipts` : "no data"}</div></div>
        </section>

        <section className="card">
          <div className="card-head"><h2>Spending by Month</h2></div>
          {data && <MonthlyBars rows={data.trend} highlight={end} onSelect={(m) => navigate(m === end ? "/" : `/?month=${m}`)} />}
        </section>

        <div className="grid-2">
          <section className="card">
            <div className="card-head"><h2>By Category</h2></div>
            {data && <RankedBars rows={data.categories} />}
          </section>
          <section className="card">
            <div className="card-head"><h2>Top Merchants</h2></div>
            {data && <RankedBars rows={data.merchants} limit={8} colored={false} />}
          </section>
        </div>
        <p className="faint">Only receipts with a date and total are counted{bills ? "" : ", and bills (rent and utilities) are left out"}. Click a month to open it on the Dashboard.</p>
      </div>
    </>
  );
}
