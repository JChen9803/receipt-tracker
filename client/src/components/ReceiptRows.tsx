import { Link } from "react-router";
import type { Receipt } from "../../../shared/types.ts";
import { CategoryTile, categoryColor } from "../categories.tsx";
import { money, relativeDay } from "../format.ts";

/** showDate=false is for lists that already sit under a day heading. */
export function ReceiptRows({ receipts, showDate = true }: { receipts: Receipt[]; showDate?: boolean }) {
  return (
    <div className="rows">
      {receipts.map((r) => (
        <Link key={r.id} className="row" to={`/receipts/${r.id}`}>
          <CategoryTile category={r.category} />
          <span style={{ minWidth: 0 }}>
            <span className="row-title" style={{ display: "block" }}>{r.merchant ?? "Unknown merchant"}</span>
            <span className="row-sub">
              {showDate && relativeDay(r.date)}
              <span className="phone-only">{showDate && " · "}{r.category}</span>
              {r.status === "needs_review" && <span className="review-pill">Review</span>}
            </span>
          </span>
          <span className="chip"><span className="dot" style={{ background: categoryColor(r.category) }} />{r.category}</span>
          <span className="row-amount">{r.total === null ? "—" : money(r.total, r.currency)}</span>
        </Link>
      ))}
    </div>
  );
}
