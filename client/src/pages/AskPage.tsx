import { IconArrowUp, IconSparkles, IconTrash } from "@tabler/icons-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { AskResult } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { useApp } from "../appState.tsx";
import { ReceiptRows } from "../components/ReceiptRows.tsx";
import { money, monthName } from "../format.ts";

const SUGGESTIONS = [
  "How much did I spend this month?",
  "Where do I spend the most?",
  "What was my biggest purchase this year?",
  "How much did I spend on dining last month?",
  "Spending by month",
];

interface Turn {
  id: number;
  question: string;
  result?: AskResult;
  error?: string;
}

const STORAGE_KEY = "ask-conversation";
const MAX_LENGTH = 300;

function loadTurns(): Turn[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((t: Turn) => t.result || t.error) : [];
  } catch {
    return [];
  }
}

export default function AskPage() {
  const { status } = useApp();
  const [turns, setTurns] = useState<Turn[]>(loadTurns);
  const [text, setText] = useState("");
  const busy = turns.some((t) => !t.result && !t.error);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(turns.slice(-20)));
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns]);


  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const id = Date.now();
    setText("");
    setTurns((all) => [...all, { id, question: q }]);
    const update = (patch: Partial<Turn>) => setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    try {
      update({ result: await api.ask(q) });
    } catch (err) {
      update({ error: err instanceof Error ? err.message : "Something went wrong." });
    }
    inputRef.current?.focus();
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(text);
  }

  const modelDown = status && status.state !== "ready";

  return (
    <div className="ask">
      <div className="page-head">
        <h1>Ask</h1>
        <span className="spacer" />
        {turns.length > 0 && (
          <button type="button" className="btn" onClick={() => setTurns([])} disabled={busy}>
            <IconTrash size={15} aria-hidden="true" />Clear
          </button>
        )}
      </div>

      {modelDown && (
        <Link className="banner" to="/settings" style={{ marginBottom: 16 }}>
          {status.label}. Questions are answered by the local model, so they won't work until it's back.
          <span className="end">Settings</span>
        </Link>
      )}

      {turns.length === 0 ? (
        <section className="ask-empty">
          <span className="brand-mark" style={{ width: 40, height: 40, borderRadius: 12 }}>
            <IconSparkles size={22} aria-hidden="true" />
          </span>
          <h2>Ask about your spending</h2>
          <p className="muted">
            Questions are answered from your receipts by the local model{status?.model ? ` (${status.model})` : ""}.
            Nothing leaves your network.
          </p>
          <div className="ask-suggestions">
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" className="chip" onClick={() => void ask(s)} disabled={busy}>{s}</button>
            ))}
          </div>
        </section>
      ) : (
        <div className="ask-thread" aria-live="polite">
          {turns.map((t) => <TurnView key={t.id} turn={t} />)}
        </div>
      )}
      <div ref={endRef} />

      <form className="ask-form" onSubmit={onSubmit}>
        <label className="visually-hidden" htmlFor="ask-input">Question</label>
        <input
          id="ask-input"
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask about your spending…"
          maxLength={MAX_LENGTH}
          autoComplete="off"
          enterKeyHint="send"
        />
        <button type="submit" className="icon-btn send" disabled={busy || !text.trim()} aria-label="Ask">
          {busy ? <span className="spinner" aria-hidden="true" /> : <IconArrowUp size={18} aria-hidden="true" />}
        </button>
      </form>
    </div>
  );
}

function TurnView({ turn }: { turn: Turn }) {
  const { result, error } = turn;
  return (
    <div className="ask-turn">
      <p className="ask-question">{turn.question}</p>
      <div className="ask-answer card">
        {!result && !error && (
          <p className="muted" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="spinner" aria-hidden="true" />Looking through your receipts…
          </p>
        )}
        {error && <p style={{ color: "var(--danger)" }}>{error}</p>}
        {result && <ResultView result={result} />}
      </div>
    </div>
  );
}

function ResultView({ result }: { result: AskResult }) {
  const { plan, rows, receipts } = result;
  const grouped = plan.metric !== "list" && plan.group_by !== "none" && rows.length > 0;
  const rowLabel = (label: string) => (plan.group_by === "month" ? monthName(label) : label);
  const rowValue = (r: AskResult["rows"][number]) =>
    plan.metric === "count" ? `${r.count}` : plan.metric === "average" ? money(r.average) : money(r.total);
  const max = Math.max(...rows.map((r) => (plan.metric === "count" ? r.count : plan.metric === "average" ? r.average : r.total)), 0);

  return (
    <>
      <p className="ask-text">{result.answer}</p>
      {result.description.length > 0 && (
        <div className="chips" style={{ flexWrap: "wrap", marginTop: 10 }} aria-label="What was looked up">
          {result.description.map((d) => <span key={d} className="chip">{d}</span>)}
        </div>
      )}
      {grouped && (
        <div className="hbars" style={{ marginTop: 14 }}>
          {rows.map((r) => {
            const v = plan.metric === "count" ? r.count : plan.metric === "average" ? r.average : r.total;
            return (
              <div key={r.label}>
                <div className="hbar-top">
                  <span>{rowLabel(r.label)}</span>
                  <span className="num" style={{ whiteSpace: "nowrap" }}>{rowValue(r)} <span className="faint">· {r.count} receipt{r.count === 1 ? "" : "s"}</span></span>
                </div>
                <div className="hbar-track"><div className="hbar-fill" style={{ width: `${max ? (v / max) * 100 : 0}%`, background: "var(--accent)" }} /></div>
              </div>
            );
          })}
        </div>
      )}
      {receipts.length > 0 && (
        plan.metric === "list" ? (
          <div style={{ marginTop: 12 }}><ReceiptRows receipts={receipts} /></div>
        ) : (
          <details className="ask-details">
            <summary>
              {receipts.length >= 50 ? "Showing the 50 most recent receipts" : `Based on ${receipts.length} receipt${receipts.length === 1 ? "" : "s"}`}
            </summary>
            <ReceiptRows receipts={receipts} />
          </details>
        )
      )}
      <p className="faint" style={{ marginTop: 10 }}>
        {result.answered_by === "model" ? "Worded by the local model; every amount checked against your receipts." : "Computed directly from your receipts."}
      </p>
    </>
  );
}
