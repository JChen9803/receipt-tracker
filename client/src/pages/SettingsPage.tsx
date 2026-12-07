import { IconRefresh } from "@tabler/icons-react";
import { api } from "../api.ts";
import { useApp } from "../appState.tsx";
import { isSnowSeason, useSeasonalEffects } from "../components/Snow.tsx";
import { useAsync } from "../useAsync.ts";

export default function SettingsPage() {
  const { status, refreshStatus, version } = useApp();
  const { data: counts } = useAsync(() => api.counts(), [version]);
  const [seasonal, setSeasonal] = useSeasonalEffects();

  return (
    <>
      <div className="page-head"><h1>Settings</h1></div>
      <div className="stack" style={{ maxWidth: 680 }}>
        <section className="card">
          <div className="card-head">
            <h2>Reading receipts</h2>
            <button type="button" className="btn" onClick={refreshStatus}><IconRefresh size={15} aria-hidden="true" />Check again</button>
          </div>
          <p style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 500 }}>
            <span className={`dot ${status?.state ?? "unavailable"}`} aria-hidden="true" />{status?.label ?? "Checking…"}
          </p>
          <p className="muted" style={{ margin: "4px 0 14px" }}>{status?.detail}</p>
          <dl className="kv">
            <dt>Reader</dt><dd>{status?.parser ?? "–"}</dd>
            {status?.model && <><dt>Model</dt><dd><code>{status.model}</code></dd></>}
            {status?.host && <><dt>Ollama address</dt><dd><code>{status.host}</code></dd></>}
            {status?.model && <><dt>Running on</dt><dd>{status.processor ?? "Not loaded right now"}</dd></>}
          </dl>
          <p className="faint" style={{ marginTop: 14 }}>
            Change these with the <code>RECEIPT_PARSER</code>, <code>OLLAMA_MODEL</code> and <code>OLLAMA_HOST</code> environment
            variables, then restart the app.
          </p>
        </section>

        <section className="card">
          <div className="card-head"><h2>Appearance</h2></div>
          <label className="check-row">
            <input type="checkbox" checked={seasonal} onChange={(e) => setSeasonal(e.target.checked)} />
            <span>
              Seasonal effects
              <span className="faint" style={{ display: "block" }}>
                Snow falls and piles up on buttons in December{isSnowSeason() ? ", like now" : ""}. Saved in this browser only.
              </span>
            </span>
          </label>
        </section>

        <section className="card">
          <div className="card-head"><h2>Your data</h2></div>
          <dl className="kv">
            <dt>Receipts</dt><dd>{counts ? `${counts.total} (${counts.confirmed} confirmed)` : "–"}</dd>
            <dt>Database</dt><dd><code>data/receipts.db</code></dd>
            <dt>Images</dt><dd><code>uploads/</code></dd>
          </dl>
          <p className="faint" style={{ marginTop: 14 }}>
            Everything stays on this computer. To back up, copy the <code>data</code> and <code>uploads</code> folders together.
          </p>
        </section>
      </div>
    </>
  );
}
