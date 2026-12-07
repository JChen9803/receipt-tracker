import type { SummaryRow } from "../../../shared/types.ts";
import { CategoryTile, categoryColor } from "../categories.tsx";
import { money, moneyShort } from "../format.ts";

/**
 * Vertical bars, one per month, each with its amount on top. `highlight` is the month drawn in the accent color.
 * Bars are keyed by position, so moving to another month grows or shrinks them instead of rebuilding them.
 */
export function MonthlyBars({ rows, highlight }: { rows: { label: string; short: string; total: number }[]; highlight?: string }) {
  const max = Math.max(...rows.map((r) => r.total), 1);
  return (
    <div className="monthly-chart" role="img" aria-label={`Spending by month: ${rows.map((r) => `${r.short} ${money(r.total)}`).join(", ")}`}>
      <div className={`bars${rows.length > 6 ? " many" : ""}`}>
        {rows.map((r, i) => (
          <div className="bar-col" key={i} title={`${r.short}: ${money(r.total)}`}>
            {r.total > 0 && <span className={`bar-value${r.label === highlight ? " current" : ""}`}>{moneyShort(r.total)}</span>}
            <div className={`bar${r.label === highlight ? " current" : ""}`} style={{ height: `${(r.total / max) * 88}%`, animationDelay: `${i * 40}ms` }} />
          </div>
        ))}
      </div>
      <div className="bar-labels">
        {rows.map((r) => <span key={r.label} className={r.label === highlight ? "current" : ""}>{r.short}</span>)}
      </div>
    </div>
  );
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
