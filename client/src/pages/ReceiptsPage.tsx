import { IconSearch, IconX } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { CATEGORIES, isCategory, type Receipt } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { useApp } from "../appState.tsx";
import { AddReceiptButtons } from "../components/AddReceipt.tsx";
import { ReceiptRows } from "../components/ReceiptRows.tsx";
import { currentMonth, dayHeading, money } from "../format.ts";
import { useAsync } from "../useAsync.ts";

export default function ReceiptsPage() {
  const [params, setParams] = useSearchParams();
  const { version } = useApp();
  const status = params.get("status") === "needs_review" ? "needs_review" : null;
  const categoryParam = params.get("category");
  const category = isCategory(categoryParam) ? categoryParam : null;
  const q = params.get("q") ?? "";
  const [text, setText] = useState(q);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (params.get("focus") === "search") searchRef.current?.focus();
  }, [params]);

  // Search as you type, a moment after the last keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (text.trim() === q) return;
      update({ q: text.trim() || null, focus: null });
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  }

  const { data, error } = useAsync<Receipt[]>(
    () => api.listReceipts({ q: q || null, status, category }),
    [q, status, category, version],
  );

  // Group by month, then by day inside each month, newest first (the list already comes sorted).
  const groups = useMemo(() => {
    const months = new Map<string, Map<string, Receipt[]>>();
    for (const r of data ?? []) {
      const month = r.date?.slice(0, 7) ?? "undated";
      const days = months.get(month) ?? new Map<string, Receipt[]>();
      const day = r.date ?? "";
      days.set(day, [...(days.get(day) ?? []), r]);
      months.set(month, days);
    }
    return [...months.entries()].map(([month, days]) => {
      const receipts = [...days.values()].flat();
      return { month, days: [...days.entries()], count: receipts.length, total: receipts.reduce((s, r) => s + (r.total ?? 0), 0) };
    });
  }, [data]);
  const thisMonth = currentMonth();

  const filtered = !!(q || status || category);

  return (
    <>
      <div className="page-head">
        <h1>Receipts</h1>
        <span className="spacer" />
        <AddReceiptButtons />
      </div>

      <div className="stack" style={{ gap: 12, marginBottom: 20 }}>
        <label className="search">
          <IconSearch size={16} aria-hidden="true" />
          <span className="visually-hidden">Search Receipts</span>
          <input ref={searchRef} type="search" value={text} onChange={(e) => setText(e.target.value)}
                 placeholder="Search merchants, items, amounts" enterKeyHint="search" />
          {text && (
            <button type="button" className="icon-btn plain" style={{ width: 24, height: 24 }} aria-label="Clear Search" onClick={() => setText("")}>
              <IconX size={14} />
            </button>
          )}
        </label>
        <div className="chips" role="group" aria-label="Filter Receipts">
          <button type="button" className={`chip${!status && !category ? " active" : ""}`}
                  onClick={() => update({ status: null, category: null })}>All</button>
          <button type="button" className={`chip${status ? " active" : ""}`} aria-pressed={!!status}
                  onClick={() => update({ status: status ? null : "needs_review" })}>To Review</button>
          {CATEGORIES.map((c) => (
            <button key={c} type="button" className={`chip${category === c ? " active" : ""}`} aria-pressed={category === c}
                    onClick={() => update({ category: category === c ? null : c })}>{c}</button>
          ))}
        </div>
      </div>

      {error && <div className="flash error" role="alert">Couldn't load receipts: {error}</div>}
      {data && !data.length && (
        <div className="card empty">
          {filtered ? "No receipts match. Try another search or filter." : "No receipts yet. Add one to get started."}
        </div>
      )}
      <div className="timeline">
        {groups.map(({ month, days, count, total }) => (
          <section key={month} className={`tl-month${month === thisMonth ? " current" : ""}`} aria-label={monthLabel(month)}>
            {/* Sticks to the top while you scroll through the month; the next month pushes it away. */}
            <header className="tl-head">
              <span className="tl-dot" aria-hidden="true" />
              <span className="tl-title">
                <h2>{month === "undated" ? "No Date" : <>{monthOnly(month)} <span className="tl-year">{month.slice(0, 4)}</span></>}</h2>
                <span className="tl-meta">{count} {count === 1 ? "receipt" : "receipts"}</span>
              </span>
              <span className="tl-total num">{money(total)}</span>
            </header>
            {days.map(([day, receipts]) => (
              <div key={day} className="tl-day">
                <h3 className="tl-day-label">{dayHeading(day || null)}</h3>
                <div className="card tl-card"><ReceiptRows receipts={receipts} showDate={false} /></div>
              </div>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}

function monthOnly(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long" });
}

function monthLabel(month: string): string {
  return month === "undated" ? "No date" : `${monthOnly(month)} ${month.slice(0, 4)}`;
}
