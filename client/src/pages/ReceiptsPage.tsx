import { IconSearch, IconX } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { CATEGORIES, isCategory, type Receipt } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { useApp } from "../appState.tsx";
import { AddReceiptButtons } from "../components/AddReceipt.tsx";
import { ReceiptRows } from "../components/ReceiptRows.tsx";
import { money, monthName } from "../format.ts";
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

  // Group by month, newest first: "November 2026 · $612.40".
  const groups = useMemo(() => {
    const map = new Map<string, Receipt[]>();
    for (const r of data ?? []) {
      const key = r.date?.slice(0, 7) ?? "undated";
      map.set(key, [...(map.get(key) ?? []), r]);
    }
    return [...map.entries()];
  }, [data]);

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
          <span className="visually-hidden">Search receipts</span>
          <input ref={searchRef} type="search" value={text} onChange={(e) => setText(e.target.value)}
                 placeholder="Search merchants, items, amounts" enterKeyHint="search" />
          {text && (
            <button type="button" className="icon-btn plain" style={{ width: 24, height: 24 }} aria-label="Clear search" onClick={() => setText("")}>
              <IconX size={14} />
            </button>
          )}
        </label>
        <div className="chips" role="group" aria-label="Filter receipts">
          <button type="button" className={`chip${!status && !category ? " active" : ""}`}
                  onClick={() => update({ status: null, category: null })}>All</button>
          <button type="button" className={`chip${status ? " active" : ""}`} aria-pressed={!!status}
                  onClick={() => update({ status: status ? null : "needs_review" })}>To review</button>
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
      {groups.map(([month, receipts]) => (
        <section key={month} className="month-group">
          <div className="month-group-head">
            <span>{month === "undated" ? "No date" : monthName(month)}</span>
            <span className="num">{money(receipts.reduce((s, r) => s + (r.total ?? 0), 0))}</span>
          </div>
          <div className="card" style={{ paddingTop: 6, paddingBottom: 6 }}><ReceiptRows receipts={receipts} /></div>
        </section>
      ))}
    </>
  );
}
