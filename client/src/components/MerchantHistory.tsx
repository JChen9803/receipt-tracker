/**
 * Your other purchases at this receipt's merchant, printed like a long paper receipt: zigzag edges, a typewriter
 * font, one line per visit (the receipt you're on is marked), and the total spent there at the bottom.
 */
import { useState } from "react";
import { Link } from "react-router";
import type { Receipt } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { money } from "../format.ts";
import { useAsync } from "../useAsync.ts";

const SHOWN = 5;

const sameMerchant = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** "DEC 08", or "DEC 08 '25" for another year. */
function shortDay(iso: string | null): string {
  if (!iso) return "NO DATE";
  const [y, m, d] = iso.split("-").map(Number);
  const day = new Date(y, m - 1, d);
  const text = day.toLocaleDateString("en-US", { month: "short", day: "2-digit" }).toUpperCase();
  return y === new Date().getFullYear() ? text : `${text} '${String(y).slice(2)}`;
}

export function MerchantHistory({ receipt }: { receipt: Receipt }) {
  const merchant = receipt.merchant?.trim() ?? "";
  const [all, setAll] = useState(false);
  // The search also matches items and amounts, so keep only receipts from this exact merchant.
  const { data } = useAsync(
    () => (merchant ? api.listReceipts({ q: merchant }) : Promise.resolve([])),
    [merchant, receipt.id],
  );
  const visits = (data ?? []).filter((r) => r.merchant && sameMerchant(r.merchant, merchant));
  // Nothing to compare with on a first visit.
  if (visits.length < 2) return null;

  const spent = visits.reduce((s, r) => s + (r.total ?? 0), 0);
  // Always reach far enough down to include the receipt you are on.
  const reach = Math.max(SHOWN, visits.findIndex((r) => r.id === receipt.id) + 1);
  const shown = all ? visits : visits.slice(0, reach);
  return (
    <section className="history-roll" aria-label={`Your history at ${merchant}`}>
      <div className="history-head">
        <div className="history-kicker">Your history at</div>
        <div className="history-merchant">{merchant}</div>
      </div>
      <div className="history-rule" aria-hidden="true" />
      <ol className="history-lines">
        {shown.map((r) => {
          const current = r.id === receipt.id;
          const items = r.items.length;
          const label = `${shortDay(r.date)} · ${current ? "this one" : items ? `${items} item${items === 1 ? "" : "s"}` : "receipt"}`;
          const amount = r.total === null ? "—" : money(r.total, r.currency);
          return (
            <li key={r.id}>
              {current ? (
                <span className="history-line current" aria-current="page"><span>▸ {label}</span><span>{amount}</span></span>
              ) : (
                <Link className="history-line" to={`/receipts/${r.id}`}><span>{label}</span><span>{amount}</span></Link>
              )}
            </li>
          );
        })}
      </ol>
      <div className="history-rule" aria-hidden="true" />
      <div className="history-total">
        <span>{visits.length} visits</span>
        <span>Total {money(spent)}</span>
      </div>
      {visits.length > reach && (
        <button type="button" className="history-more" aria-expanded={all} onClick={() => setAll((a) => !a)}>
          *** {all ? "Show fewer" : `Show ${visits.length - reach} more`} ***
        </button>
      )}
    </section>
  );
}
