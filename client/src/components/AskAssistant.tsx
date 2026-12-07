/** "Ask": a floating button on every page that opens a chat panel for spending questions. */
import { IconArrowUp, IconSparkles, IconTrash, IconX } from "@tabler/icons-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { type AskResult, type AskRow, metricValue } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { useApp } from "../appState.tsx";
import { money, monthName } from "../format.ts";
import { ReceiptRows } from "./ReceiptRows.tsx";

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

const STAR = "M12 1C12 7.5 16.5 12 23 12C16.5 12 12 16.5 12 23C12 16.5 7.5 12 1 12C7.5 12 12 7.5 12 1Z";

/** Three four-point stars, each its own color (see .sparkle in styles.css). */
function Sparkle({ size }: { size: number }) {
  return (
    <svg className="sparkle" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path className="s1" d={STAR} transform="translate(0 5) scale(0.72)" />
      <path className="s2" d={STAR} transform="translate(13 1) scale(0.42)" />
      <path className="s3" d={STAR} transform="translate(15.5 15) scale(0.3)" />
    </svg>
  );
}

export function AskAssistant() {
  const { status } = useApp();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>(loadTurns);
  const [text, setText] = useState("");
  const busy = turns.some((t) => !t.result && !t.error);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(turns.slice(-20)));
  }, [turns]);

  // Keep the newest answer in view while the panel is open.
  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ block: "end" });
  }, [turns, open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Following a receipt link from an answer goes to that page, so get out of the way.
  useEffect(() => setOpen(false), [pathname]);

  function close() {
    setOpen(false);
    requestAnimationFrame(() => fabRef.current?.focus()); // the button is back on the next frame
  }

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
  // On a phone the review screen has its own sticky Confirm button in that corner.
  const onReview = /^\/receipts\/\d+/.test(pathname);

  return (
    <>
      {!open && (
        <button
          ref={fabRef}
          type="button"
          className={`ask-fab${onReview ? " hide-on-phone" : ""}`}
          onClick={() => setOpen(true)}
          aria-label="Ask About Your Spending"
          title="Ask About Your Spending"
        >
          {busy ? <span className="spinner" aria-hidden="true" /> : <Sparkle size={22} />}
          <span className="ask-fab-label" aria-hidden="true">Ask</span>
        </button>
      )}

      {open && (
        <section
          className="ask-panel"
          role="dialog"
          aria-label="Ask About Your Spending"
          onKeyDown={(e) => { if (e.key === "Escape") close(); }}
        >
          <header className="ask-panel-head">
            <span className="brand-mark"><IconSparkles size={17} aria-hidden="true" /></span>
            <span>Ask</span>
            <span style={{ flex: 1 }} />
            {turns.length > 0 && (
              <button type="button" className="icon-btn plain" onClick={() => setTurns([])} disabled={busy}
                aria-label="Clear Conversation" title="Clear Conversation">
                <IconTrash size={17} aria-hidden="true" />
              </button>
            )}
            <button type="button" className="icon-btn plain" onClick={close} aria-label="Close" title="Close">
              <IconX size={18} aria-hidden="true" />
            </button>
          </header>

          <div className="ask-panel-body">
            {modelDown && (
              <Link className="banner" to="/settings" style={{ marginBottom: 16 }}>
                {status.label}. Questions are answered by the local model, so they won't work until it's back.
                <span className="end">Settings</span>
              </Link>
            )}

            {turns.length === 0 ? (
              <div className="ask-empty">
                <h2>Ask About Your Spending</h2>
                <p className="muted">
                  Answered from your receipts by the local model{status?.model ? ` (${status.model})` : ""}.
                  Nothing leaves your network.
                </p>
                <div className="ask-suggestions">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} type="button" className="chip" onClick={() => void ask(s)} disabled={busy}>{s}</button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="ask-thread" aria-live="polite">
                {turns.map((t) => <TurnView key={t.id} turn={t} />)}
              </div>
            )}
            <div ref={endRef} />
          </div>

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
        </section>
      )}
    </>
  );
}

function TurnView({ turn }: { turn: Turn }) {
  const { result, error } = turn;
  return (
    <div className="ask-turn">
      <p className="ask-question">{turn.question}</p>
      <div className="ask-answer">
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
  const valueOf = (r: AskRow) => metricValue(plan.metric, r);
  const shown = (r: AskRow) => (plan.metric === "count" ? `${r.count}` : money(valueOf(r)));
  const max = Math.max(...rows.map(valueOf), 0);

  return (
    <>
      <p className="ask-text">{result.answer}</p>
      {result.description.length > 0 && (
        <div className="chips" style={{ flexWrap: "wrap", marginTop: 10 }} aria-label="What Was Looked Up">
          {result.description.map((d) => <span key={d} className="chip">{d}</span>)}
        </div>
      )}
      {grouped && (
        <div className="hbars" style={{ marginTop: 14 }}>
          {rows.map((r) => (
            <div key={r.label}>
              <div className="hbar-top">
                <span>{rowLabel(r.label)}</span>
                <span className="num" style={{ whiteSpace: "nowrap" }}>
                  {shown(r)} <span className="faint">· {r.count} receipt{r.count === 1 ? "" : "s"}</span>
                </span>
              </div>
              <div className="hbar-track">
                <div className="hbar-fill" style={{ width: `${max ? (valueOf(r) / max) * 100 : 0}%`, background: "var(--accent)" }} />
              </div>
            </div>
          ))}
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
