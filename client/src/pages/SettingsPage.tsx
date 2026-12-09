import { IconRefresh } from "@tabler/icons-react";
import { api } from "../api.ts";
import { useApp } from "../appState.tsx";
import { useAsync } from "../useAsync.ts";
import { useAuth } from "../auth.tsx";
import { AccountCard, UsersCard } from "../components/AccountSettings.tsx";
import { ThemePicker } from "../theme.tsx";

export default function SettingsPage() {
  const { status, refreshStatus, version } = useApp();
  const { user } = useAuth();
  const { data: counts } = useAsync(() => api.counts(), [version]);

  return (
    <>
      <div className="page-head"><h1>Settings</h1></div>
      <div className="stack" style={{ maxWidth: 680 }}>
        <AccountCard />
        <section className="card">
          <div className="card-head"><h2>Appearance</h2></div>
          <ThemePicker />
          <p className="faint" style={{ marginTop: 12 }}>System follows your device's light or dark setting. Saved on this browser.</p>
        </section>
        {user.type === "admin" && <UsersCard />}
        <section className="card">
          <div className="card-head">
            <h2>Reading Receipts</h2>
            <button type="button" className="btn" onClick={refreshStatus}><IconRefresh size={15} aria-hidden="true" />Check Again</button>
          </div>
          <p style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 500 }}>
            <span className={`dot ${status?.state ?? "unavailable"}`} aria-hidden="true" />{status?.label ?? "Checking…"}
          </p>
          <p className="muted" style={{ margin: "4px 0 14px" }}>{status?.detail}</p>
          <dl className="kv">
            <dt>Reader</dt><dd>{status?.parser ?? "–"}</dd>
            {status?.model && <><dt>Model</dt><dd><code>{status.model}</code></dd></>}
            {status?.host && <><dt>Ollama Address</dt><dd><code>{status.host}</code></dd></>}
            {status?.model && <><dt>Running On</dt><dd>{status.processor ?? "Not loaded right now"}</dd></>}
          </dl>
          <p className="faint" style={{ marginTop: 14 }}>
            Change these with the <code>RECEIPT_PARSER</code>, <code>OLLAMA_MODEL</code> and <code>OLLAMA_HOST</code> environment
            variables, then restart the app.
          </p>
        </section>

        <section className="card">
          <div className="card-head"><h2>Your Data</h2></div>
          <dl className="kv">
            <dt>Your Receipts</dt><dd>{counts ? `${counts.total} (${counts.confirmed} confirmed)` : "–"}</dd>
            <dt>Database</dt><dd><code>data/receipts.db</code></dd>
            <dt>Images</dt><dd><code>uploads/</code></dd>
          </dl>
          <p className="faint" style={{ marginTop: 14 }}>
            Everything stays on this computer. To back up, copy the <code>data</code> and <code>uploads</code> folders together. They hold every user's receipts.
          </p>
        </section>
      </div>
    </>
  );
}
