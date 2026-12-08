import { IconChevronLeft, IconPlus, IconX } from "@tabler/icons-react";
import { type FormEvent, type ReactNode, useLayoutEffect, useState } from "react";
import { useNavigate } from "react-router";
import { CATEGORIES } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { useApp } from "../appState.tsx";
import { categoryColor } from "../categories.tsx";
import { useFlash } from "../flash.tsx";
import { money, todayIso } from "../format.ts";

type ItemRow = { key: number; name: string; price: string };

const canGoBack = () => ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0;
const amount = (text: string) => Number(text.trim().replace(/[$,]/g, ""));

/** A receipt typed in by hand: no photo, saved as confirmed. */
export default function NewReceiptPage() {
  const navigate = useNavigate();
  const { flash, clear } = useFlash();
  const { changed } = useApp();
  const [saving, setSaving] = useState(false);
  const [values, setValues] = useState({ merchant: "", date: todayIso(), total: "", category: "" });
  const [items, setItems] = useState<ItemRow[]>([]);
  const [nextKey, setNextKey] = useState(0);
  const [focusKey, setFocusKey] = useState<number | null>(null);

  // Put the cursor in a new item's name as soon as its row is on the page.
  useLayoutEffect(() => {
    if (focusKey !== null) document.getElementById(`item-name-${focusKey}`)?.focus();
  }, [focusKey]);

  const set = (field: keyof typeof values) => (value: string) => setValues((v) => ({ ...v, [field]: value }));
  const setItem = (key: number, field: "name" | "price", value: string) =>
    setItems((rows) => rows.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  const addItem = () => {
    setItems((rows) => [...rows, { key: nextKey, name: "", price: "" }]);
    setNextKey((k) => k + 1);
    setFocusKey(nextKey);
  };
  const removeItem = (key: number) => setItems((rows) => rows.filter((r) => r.key !== key));

  const priced = items.filter((r) => r.price.trim() && Number.isFinite(amount(r.price)));
  const itemsSum = Math.round(priced.reduce((s, r) => s + amount(r.price), 0) * 100) / 100;
  const total = amount(values.total);
  const showSum = priced.length > 0 && values.total.trim() && Number.isFinite(total) && Math.abs(itemsSum - total) >= 0.01;

  const back = () => (canGoBack() ? navigate(-1) : navigate("/"));

  async function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    clear();
    setSaving(true);
    try {
      await api.addManual({ ...values, items: items.map(({ name, price }) => ({ name, price })) });
      changed();
      flash("ok", "Receipt added.");
      back();
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Couldn't save.");
      setSaving(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <button type="button" className="icon-btn plain" aria-label="Back" onClick={back}>
          <IconChevronLeft size={18} />
        </button>
        <h1>New Receipt</h1>
      </div>

      <section className="card manual-card">
        <form id="manual-form" className="fields" onSubmit={onSave}>
          <Field id="m-merchant" label="Merchant">
            <input id="m-merchant" value={values.merchant} onChange={(e) => set("merchant")(e.target.value)}
                   autoComplete="off" required autoFocus maxLength={200} placeholder="Where you shopped" />
          </Field>
          <div className="field-pair">
            <Field id="m-date" label="Date">
              <input id="m-date" type="date" value={values.date} onChange={(e) => set("date")(e.target.value)} required />
            </Field>
            <Field id="m-total" label="Total (USD)">
              <input id="m-total" inputMode="decimal" value={values.total} onChange={(e) => set("total")(e.target.value)}
                     autoComplete="off" required placeholder="0.00" />
            </Field>
          </div>
          <Field id="m-category" label="Category">
            <span className="dot" style={{ background: values.category ? categoryColor(values.category) : "var(--line-strong)" }} aria-hidden="true" />
            <select id="m-category" value={values.category} onChange={(e) => set("category")(e.target.value)}>
              <option value="">Auto (based on the merchant)</option>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>

          <div className="field">
            <div className="field-label">
              <span>Items <span className="faint">(optional)</span></span>
              {priced.length > 0 && <span className="num">{money(itemsSum)}</span>}
            </div>
            {items.length > 0 && (
              <div className="item-rows">
                {items.map((r, i) => (
                  <div className="item-row" key={r.key}>
                    <div className="input-wrap">
                      <input id={`item-name-${r.key}`} value={r.name} onChange={(e) => setItem(r.key, "name", e.target.value)}
                             aria-label={`Item ${i + 1} name`} placeholder="Item" autoComplete="off" maxLength={200} />
                    </div>
                    <div className="input-wrap price">
                      <input value={r.price} onChange={(e) => setItem(r.key, "price", e.target.value)} inputMode="decimal"
                             aria-label={`Item ${i + 1} price`} placeholder="0.00" autoComplete="off" />
                    </div>
                    <button type="button" className="icon-btn plain" aria-label={`Remove Item ${i + 1}`} title="Remove Item"
                            onClick={() => removeItem(r.key)}>
                      <IconX size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button type="button" className="link-btn add-item" onClick={addItem}>
              <IconPlus size={14} aria-hidden="true" />Add Item
            </button>
            {showSum && (
              <p className="faint" style={{ margin: 0 }}>
                Items add up to {money(itemsSum)}, {itemsSum < total ? `${money(total - itemsSum)} less` : `${money(itemsSum - total)} more`} than the total.
              </p>
            )}
          </div>
        </form>

        <div className="confirm-bar">
          <button type="submit" form="manual-form" className="btn primary large" style={{ width: "100%" }} disabled={saving}>
            {saving ? "Saving…" : "Add Receipt"}
          </button>
        </div>
      </section>
    </>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="field">
      <div className="field-label"><label htmlFor={id}>{label}</label></div>
      <div className="input-wrap">{children}</div>
    </div>
  );
}
