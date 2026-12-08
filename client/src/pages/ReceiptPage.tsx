import { IconAlertTriangle, IconBuildingStore, IconChevronDown, IconChevronLeft, IconTrash } from "@tabler/icons-react";
import { type CSSProperties, type FormEvent, type ReactNode, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { type Receipt, type ReviewField } from "../../../shared/types.ts";
import { api, ApiRequestError } from "../api.ts";
import { useApp } from "../appState.tsx";
import { categoryColor, categoryIcon } from "../categories.tsx";
import { CategoryField, DateField } from "../components/Pickers.tsx";
import { useFlash } from "../flash.tsx";
import { fullDate, money } from "../format.ts";
import { MerchantHistory } from "../components/MerchantHistory.tsx";
import { PrivateImage } from "../components/PrivateImage.tsx";
import NotFound from "./NotFound.tsx";

type State = { kind: "loading" } | { kind: "missing" } | { kind: "error"; message: string } | { kind: "ready"; receipt: Receipt };

export default function ReceiptPage() {
  const id = Number(useParams().id);
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });
    if (!Number.isInteger(id)) {
      setState({ kind: "missing" });
      return;
    }
    api.getReceipt(id)
      .then((receipt) => !cancelled && setState({ kind: "ready", receipt }))
      .catch((err: Error) => {
        if (cancelled) return;
        setState(err instanceof ApiRequestError && err.status === 404
          ? { kind: "missing" }
          : { kind: "error", message: err.message });
      });
    return () => { cancelled = true; };
  }, [id]);

  switch (state.kind) {
    case "loading": return <p className="muted">Loading…</p>;
    case "missing": return <NotFound what="receipt" />;
    case "error": return <div className="flash error" role="alert">Couldn't load this receipt: {state.message}</div>;
    case "ready": return <ReceiptView key={state.receipt.id} receipt={state.receipt} />;
  }
}

const ITEMS_PREVIEW = 3;

/** Back to wherever you came from, or the dashboard if this page was opened directly. */
const canGoBack = () => ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0;

function ReceiptView({ receipt: r }: { receipt: Receipt }) {
  const navigate = useNavigate();
  const { flash, clear } = useFlash();
  const { changed } = useApp();
  const [saving, setSaving] = useState(false);
  const [showAllItems, setShowAllItems] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [values, setValues] = useState({
    merchant: r.merchant ?? "",
    date: r.date ?? "",
    total: r.total === null ? "" : r.total.toFixed(2),
    category: r.category,
  });
  // A field stops asking to be checked once you've touched it.
  const [touched, setTouched] = useState<Set<ReviewField>>(new Set());
  const confirmed = r.status === "confirmed";
  const image = r.image_path ? `/uploads/${encodeURIComponent(r.image_path)}` : null;

  const set = (field: ReviewField) => (value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setTouched((t) => new Set(t).add(field));
  };
  const needsCheck = (field: ReviewField) => !confirmed && r.flags.includes(field) && !touched.has(field);
  const isMissing = (field: ReviewField) => !values[field].trim();
  const checkCount = (["merchant", "date", "total"] as const).filter((f) => needsCheck(f) || isMissing(f)).length
    + (needsCheck("category") ? 1 : 0);

  async function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    clear();
    setSaving(true);
    try {
      await api.update(r.id, values);
      changed();
      flash("ok", confirmed ? "Saved." : "Receipt confirmed.");
      if (canGoBack()) navigate(-1); else navigate("/");
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Couldn't save.");
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!window.confirm("Delete this receipt and its photo? This can't be undone.")) return;
    clear();
    try {
      await api.remove(r.id);
      changed();
      flash("ok", "Receipt deleted.");
      navigate("/receipts", { replace: true });
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Couldn't delete.");
    }
  }

  const visibleItems = showAllItems ? r.items : r.items.slice(0, ITEMS_PREVIEW);
  const CategoryIcon = categoryIcon(values.category);

  return (
    <>
      <div className="page-head">
        <button type="button" className="icon-btn plain" aria-label="Back" onClick={() => (canGoBack() ? navigate(-1) : navigate("/"))}>
          <IconChevronLeft size={18} />
        </button>
        <h1>{confirmed ? "Receipt" : "Review Receipt"}</h1>
        <span key={r.status} className={`status-chip pop ${r.status}`}>{confirmed ? "Confirmed" : "Needs Review"}</span>
        <span className="spacer" />
        <button type="button" className="icon-btn plain" aria-label="Delete Receipt" title="Delete Receipt" onClick={onDelete}>
          <IconTrash size={17} />
        </button>
      </div>

      {/* One card: the colored banner across the top, then the photo beside the details, so they read as one receipt. */}
      <section className={`card receipt-card${image ? "" : " no-photo"}`}>
        <div className="receipt-banner" style={{ "--cat": categoryColor(values.category) } as CSSProperties}>
          {/* Like an invoice header: who and when on the left, the total on the right (stacked on phones). */}
          <div className="receipt-banner-info">
            <div className="receipt-banner-merchant">{values.merchant || "Unknown merchant"}</div>
            <div className="receipt-banner-meta">
              <span className="receipt-banner-date">{values.date ? fullDate(values.date) : "No date"}</span>
              <span className="receipt-banner-pill"><CategoryIcon size={14} aria-hidden="true" />{values.category}</span>
            </div>
          </div>
          <div className="receipt-banner-amount">
            <div className="receipt-banner-label">Total</div>
            <div className="summary-total num">{values.total && Number.isFinite(Number(values.total)) ? money(Number(values.total), r.currency) : "–"}</div>
          </div>
        </div>

        <div className="receipt-body">
          {image && (
            <div className={`receipt-image${photoOpen ? " expanded" : ""}`}>
              <PrivateImage key={image} src={image} alt="Receipt photo" />
              {/* Phones show a strip of the photo; this opens the rest. */}
              <button type="button" className="photo-expand" aria-expanded={photoOpen} onClick={() => setPhotoOpen((o) => !o)}>
                {photoOpen ? "Show Less" : "Show Whole Photo"}
                <IconChevronDown size={14} className={`menu-chevron${photoOpen ? " open" : ""}`} aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="receipt-details">
            {!confirmed && checkCount > 0 && (
              <p className="muted" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <IconAlertTriangle size={15} style={{ color: "var(--warn)" }} aria-hidden="true" />
                {checkCount === 1 ? "1 field needs a look" : `${checkCount} fields need a look`} before you confirm.
              </p>
            )}

            <form id="receipt-form" className="fields" onSubmit={onSave}>
              <Field id="f-merchant" label="Merchant" check={needsCheck("merchant")} missing={isMissing("merchant")}>
                <IconBuildingStore size={17} className="field-icon" aria-hidden="true" />
                <input id="f-merchant" value={values.merchant} onChange={(e) => set("merchant")(e.target.value)} autoComplete="off" />
              </Field>
              <Field id="f-date" label="Date" check={needsCheck("date")} missing={isMissing("date")} bare>
                <DateField id="f-date" value={values.date} onChange={set("date")} check={needsCheck("date")} />
              </Field>
              <Field id="f-total" label={`Total (${r.currency})`} check={needsCheck("total")} missing={isMissing("total")}>
                <span className="field-icon prefix" aria-hidden="true">{r.currency === "USD" ? "$" : r.currency}</span>
                <input id="f-total" inputMode="decimal" value={values.total} onChange={(e) => set("total")(e.target.value)} autoComplete="off" />
              </Field>
              <Field id="f-category" label="Category" check={needsCheck("category")} bare>
                <CategoryField id="f-category" value={values.category} onChange={set("category")} auto={false} check={needsCheck("category")} />
              </Field>
            </form>

            {r.items.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <div className="field-label"><span>Items</span><span>{r.items.length}</span></div>
                <div className="items-list">
                  {visibleItems.map((it, i) => (
                    <div className="item" key={i}><span>{it.name}</span><span className="num">{money(it.price, r.currency)}</span></div>
                  ))}
                </div>
                {r.items.length > ITEMS_PREVIEW && (
                  <button type="button" className="link-btn" onClick={() => setShowAllItems((s) => !s)} aria-expanded={showAllItems}>
                    {showAllItems ? "Show Fewer" : `${r.items.length - ITEMS_PREVIEW} More`}
                  </button>
                )}
              </div>
            )}

            {image && (
              <details className="raw">
                <summary>Raw Parser Output</summary>
                <pre>{r.raw_text || "(nothing extracted)"}</pre>
              </details>
            )}

            <div className="confirm-bar">
              <button type="submit" form="receipt-form" className="btn primary large" style={{ width: "100%" }} disabled={saving}>
                {saving ? "Saving…" : confirmed ? "Save Changes" : "Confirm Receipt"}
              </button>
            </div>
          </div>
        </div>
      </section>

      <MerchantHistory receipt={r} />
    </>
  );
}

/** A label (with a Check or Missing note) over an input box; `bare` is for pickers that draw their own box. */
function Field({ id, label, check, missing, bare, children }: {
  id: string; label: string; check: boolean; missing?: boolean; bare?: boolean; children: ReactNode;
}) {
  return (
    <div className="field">
      <div className="field-label">
        <label htmlFor={id}>{label}</label>
        {check ? <span className="field-note check"><IconAlertTriangle size={12} aria-hidden="true" />Check</span>
          : missing ? <span className="field-note missing">Missing</span> : null}
      </div>
      {bare ? children : <div className={`input-wrap${check ? " check" : ""}`}>{children}</div>}
    </div>
  );
}
